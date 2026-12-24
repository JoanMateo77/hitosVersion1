import { useState, type CSSProperties } from "react";
import type { Task } from "@/lib/types";
import { dueLabel, dueState, type WeekLoad } from "@/domain/weekTasks";
import { looseArea } from "@/domain/looseArea";
import { formatDuration } from "@/domain/timeFormat";
import { WEEKDAY_SHORT } from "@/domain/weekdays";
import { formatWeekday } from "@/lib/date";
import { IconPlus } from "@/components/icons";
import { DragHandle, type DragHandleProps } from "@/screens/tasks/DragHandle";
import "@/styles/tasks.css";

/** Tareas visibles antes de "Ver las N": la bandeja no debe tapar la semana. */
const PREVIEW = 3;

/**
 * Bandeja "Sin día" de la vista de semana: las tareas anotadas para la semana,
 * cada una con los siete días a un toque. Los días pasados no se ofrecen. Vacía
 * se ve igual mientras se pueda anotar: es la entrada a las tareas de la semana.
 */
export function WeekTray({
  tasks,
  load,
  week,
  today,
  onAssign,
  onOpen,
  onAdd,
  dragHandle,
}: Readonly<{
  tasks: Task[];
  load: WeekLoad;
  week: string[];
  today: string;
  onAssign: (task: Task, day: string) => void;
  onOpen: (task: Task) => void;
  /** Ausente si la semana ya pasó o la base no admite tareas sin día. */
  onAdd?: () => void;
  dragHandle?: (taskId: string) => DragHandleProps;
}>) {
  const [expanded, setExpanded] = useState(false);
  if (tasks.length === 0 && !onAdd) return null;
  const visible = expanded ? tasks : tasks.slice(0, PREVIEW);
  const summary =
    load.estimatedMin > 0
      ? `${formatDuration(load.estimatedMin)} por ubicar`
      : "Sin tiempo estimado";
  return (
    <section className="wk-tray" aria-label="Tareas sin día" data-drop="week">
      <div className="wk-tray__head">
        <span className="section-title">
          {tasks.length > 0 ? `Sin día · ${tasks.length}` : "Sin día"}
        </span>
        {tasks.length > 0 && <span className="wk-tray__load">{summary}</span>}
        {tasks.length > 0 && onAdd && (
          <button
            type="button"
            className="today-later__add"
            aria-label="Anotar una tarea para la semana"
            onClick={onAdd}
          >
            <IconPlus size={16} />
          </button>
        )}
      </div>
      <ul className="wk-tray__list">
        {tasks.length === 0 && onAdd && (
          <li className="wk-empty">
            <button
              type="button"
              className="wk-empty__btn"
              onClick={onAdd}
            >
              <span className="wk-empty__plus" aria-hidden="true">
                <IconPlus size={16} />
              </span>
              <span className="wk-row__text">
                <span className="wk-row__title">
                  Anota lo que debe salir {week.includes(today) ? "esta" : "esa"} semana
                </span>
                <span className="wk-leftovers__list">
                  Sin decidir el día. Luego le pones uno con un toque.
                </span>
              </span>
            </button>
          </li>
        )}
        {visible.map((t) => {
          const due = dueLabel(t, today);
          const urgent = ["today", "overdue"].includes(dueState(t, today));
          const meta = [
            t.durationMin ? formatDuration(t.durationMin) : null,
            due,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li
              key={t.id}
              className="wk-tray__item"
              data-drag-row
              style={
                {
                  "--c": `var(--niche-${looseArea(t.title, t.area)})`,
                } as CSSProperties
              }
            >
              <span className="wk-tray__top">
                {dragHandle && <DragHandle {...dragHandle(t.id)} />}
                <button
                  type="button"
                  className="wk-tray__open"
                  onClick={() => onOpen(t)}
                >
                  <span className="wk-row__dot" aria-hidden="true" />
                  <span className="wk-row__text">
                    <span className="wk-row__title">{t.title}</span>
                    {meta && (
                      <span
                        className={`wk-row__due${urgent ? " wk-row__due--urgent" : ""}`}
                      >
                        {meta}
                      </span>
                    )}
                  </span>
                </button>
              </span>
              <span
                className="wk-tray__days"
                role="group"
                aria-label={`Elegir día para "${t.title}"`}
              >
                {week.map((day, i) => (
                  <button
                    key={day}
                    type="button"
                    className={`wk-tray__day${day === today ? " wk-tray__day--today" : ""}${t.dueDate && day > t.dueDate ? " wk-tray__day--late" : ""}`}
                    disabled={day < today}
                    aria-label={`${formatWeekday(day)}${t.dueDate && day > t.dueDate ? ", después del plazo" : ""}`}
                    onClick={() => onAssign(t, day)}
                  >
                    {WEEKDAY_SHORT[i]}
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      {tasks.length > PREVIEW && (
        <button
          type="button"
          className="btn--link wk-tray__more"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Ver menos" : `Ver las ${tasks.length}`}
        </button>
      )}
    </section>
  );
}
