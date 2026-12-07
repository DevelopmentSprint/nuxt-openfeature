import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', '.nuxt/**', '.output/**', '**/.nuxt/**', '**/.output/**', '**/node_modules/**', '**/.data/**', 'coverage/**']
  },
  js.configs.recommended,
  // TypeScript-aware rules for .ts and the <script lang="ts"> blocks of SFCs.
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        sourceType: 'module',
        ecmaVersion: 'latest'
      }
    }
  },
  {
    files: ['**/*.ts', '**/*.mts', '**/*.vue'],
    rules: {
      // TypeScript resolves identifiers itself; the core rule does not know
      // about globals from types such as $fetch or defineNuxtConfig.
      'no-undef': 'off',
      // Replaced by the TypeScript-aware version, which understands types.
      // A leading underscore marks a deliberately unused binding.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_'
      }]
    }
  }
)
