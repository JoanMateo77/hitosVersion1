import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

/**
 * ESLint (flat config) para Hito — React 19 + TypeScript + Vite.
 * Revisa errores reales y malas prácticas: reglas de Hooks, variables sin usar,
 * `any` y demás. No formatea (eso queda para Prettier si se suma después).
 */
export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'test-results', 'node_modules', 'eslint.config.js', '.claude'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // Módulos de contexto (Provider + su hook + constantes co-localizados a
    // propósito): fast-refresh funciona igual en la práctica, así que apagamos
    // este warning de DX en vez de partir el archivo y reescribir imports.
    files: ['src/app/**/*.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    // Nada secreto en el cliente: las claves de servicio, IA o pagos van en
    // una edge function. Lo que lleve VITE_ termina publicado en el bundle.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "MemberExpression[object.property.name='env'][property.name=/SECRET|SERVICE_ROLE|PRIVATE|OPENAI|ANTHROPIC|STRIPE|WOMPI/]",
          message: 'Variable secreta en el cliente: muévela a una edge function.',
        },
        {
          selector: 'Literal[value=/service_role/i]',
          message: 'La service_role key nunca va en el cliente.',
        },
      ],
    },
  },
  {
    // Arquitectura limpia: domain/ es lógica pura, sin UI, React ni base de datos.
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-dom', 'react/*', '@supabase/*'],
              message: 'domain/ no depende de React ni de Supabase.',
            },
            {
              group: [
                '@/app/*',
                '@/components/*',
                '@/hooks/*',
                '@/screens/*',
                '@/services/*',
                '@/lib/supabase',
                '@/lib/storage',
                '@/lib/push',
              ],
              message: 'domain/ no importa capas externas: recibe los datos por parámetro.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.test.{ts,tsx}'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['scripts/**/*.mjs', 'commitlint.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Service workers (public/): corren en otro contexto global que el browser.
    files: ['public/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
)
