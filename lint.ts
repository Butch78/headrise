// The linting and formatting of the app and the website. Every finished rule of every plugin that suits
// this code is on, and a warning fails the check too. What is off, or set otherwise, says why.
const on = "error" as const
const off = "off" as const
const set = <const Options>(options: Options): [typeof on, Options] => [on, options]

/** The rules, on top of a preset of Effect's own, which each of the two brings along. */
export const lint = (effect: { readonly rules?: object }) => ({
  plugins: [
    "eslint" as const,
    "typescript" as const,
    "unicorn" as const,
    "oxc" as const,
    "import" as const,
    "promise" as const,
    "node" as const,
    "vitest" as const,
    "jsdoc" as const,
    // Effect's own. The type does not know it, since it comes with effect-tsgo.
    "effecttsgo" as string as "eslint"
  ],
  // "nursery" is left out: its rules are not finished.
  categories: { correctness: on, suspicious: on, pedantic: on, perf: on, style: on, restriction: on },
  options: { typeAware: true, typeCheck: true, denyWarnings: true, reportUnusedDisableDirectives: on },
  env: { builtin: true },
  ignorePatterns: ["dist/**"],
  jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
  rules: {
    ...Object.fromEntries(Object.keys(effect.rules ?? {}).map((rule) => [rule, on])),
    "vite-plus/prefer-vite-plus-imports": on,
    "vite-plus/vitest-matcher-types": on,

    // Contradicts another rule that is on, or the formatter.
    "import/no-named-export": off, // no-default-export
    "import/prefer-default-export": off, // no-default-export
    "eslint/no-ternary": off, // unicorn/prefer-ternary
    "eslint/no-undefined": off, // exactOptionalPropertyTypes needs it
    "eslint/sort-imports": off, // the formatter sorts them
    "unicorn/no-nested-ternary": off, // wants brackets that the formatter takes away

    // Fights how Effect is written.
    "eslint/new-cap": off, // Schema.Struct() and Data.TaggedEnum() are calls
    "eslint/func-names": off, // Effect.gen(function*() {})
    "eslint/max-classes-per-file": off, // schemas, errors and services are small classes
    "eslint/no-redeclare": off, // a schema and its type share a name; tsrs finds real ones
    "eslint/no-underscore-dangle": set({ allow: ["_tag"] }),
    "import/no-namespace": off, // import * as Alchemy
    "import/no-self-import": off, // export * as GymStore from "./gym.ts"
    "oxc/no-barrel-file": off, // the same line
    "typescript/explicit-function-return-type": off, // errors and services are inferred
    "typescript/explicit-module-boundary-types": off, // the same
    "typescript/explicit-member-accessibility": off, // Context.Service classes have only public members
    "typescript/prefer-readonly-parameter-types": off, // Effect's own types are not readonly
    "typescript/promise-function-async": off, // Effect.promise(() => fetch())
    "typescript/no-empty-interface": off, // interface Food extends Schema.Type<typeof Food> {}
    "typescript/no-empty-object-type": set({ allowInterfaces: "with-single-extends" }),
    "typescript/consistent-return": off, // a generator that ends early; tsrs checks the type
    "typescript/strict-void-return": off, // NodeRuntime.runMain
    "promise/prefer-await-to-callbacks": off, // takes Effect.catch for a promise's
    "promise/prefer-await-to-then": off, // the same
    "unicorn/throw-new-error": off, // takes Schema.TaggedError for an error
    "unicorn/max-nested-calls": off, // a page is nested calls
    "unicorn/no-array-callback-reference": off, // list.map(portionOf)
    "unicorn/no-array-method-this-argument": off, // takes Effect.map(effect, f) for an array's

    // Rules of Effect's for libraries, or that Effect turns off in its own code.
    "effecttsgo/api-stability-leak": off,
    "effecttsgo/experimental-api-usage": off, // effect/ui, which the whole app is made of
    "effecttsgo/unstable-api-usage": off,
    "effecttsgo/missing-pipeable-signature": off,
    "effecttsgo/missed-pipeable-opportunity": off,
    "effecttsgo/no-static-layer-on-service": off, // every service here is used
    "effecttsgo/prefer-effect-array": off, // plain lists, text and numbers stay plain
    "effecttsgo/prefer-effect-number": off,
    "effecttsgo/prefer-effect-record": off,
    "effecttsgo/prefer-effect-string": off,
    "effecttsgo/prefer-schema-over-json": off, // replaced by the two rules for global-json
    "effecttsgo/yield-in-call-argument": off,
    "effecttsgo/strict-boolean-expressions": off, // typescript/strict-boolean-expressions does the same
    "effecttsgo/sql-tagged-row-type-to-sql-schema": off, // the tables are this app's own
    "effecttsgo/crypto-random-uuid": off, // browsers, Workers and Node all have a safe one
    "effecttsgo/crypto-random-uuid-in-effect": off,
    "effecttsgo/global-date": off, // days are those of the device, or of a time that is given
    "effecttsgo/global-date-in-effect": off,
    "effecttsgo/global-json": off, // plain values for json_each, and what is read goes through a schema
    "effecttsgo/global-json-in-effect": off,
    "effecttsgo/node-builtin-import": off, // the few programs for the command line

    // For browsers and programs older than these.
    "oxc/no-async-await": off,
    "oxc/no-optional-chaining": off,
    "oxc/no-rest-spread-properties": off,
    "import/no-nodejs-modules": off,
    "node/no-process-env": off,
    "node/no-sync": off,

    // Taste. The types, the names and the eye do better here.
    "eslint/id-length": off,
    "eslint/no-magic-numbers": off, // grams, hours and sets are all numbers
    "eslint/no-nested-ternary": off,
    "eslint/no-shadow": off, // ({ day, kg }) => inside a page that has a day
    "eslint/one-var": [on, "never"] as [typeof on, "never"],
    "eslint/capitalized-comments": off, // some begin with the name of a command
    "eslint/no-inline-comments": off,
    "eslint/no-plusplus": set({ allowForLoopAfterthoughts: true }),
    "eslint/no-use-before-define": set({ functions: false, variables: false }),
    "eslint/no-useless-return": off, // every case of a switch ends in one
    "eslint/prefer-destructuring": set({ object: true, array: false }),
    "oxc/no-map-spread": off,
    "unicorn/no-useless-undefined": set({ checkArguments: false }),
    "eslint/no-duplicate-imports": set({ allowSeparateTypeImports: true }),
    "eslint/default-case": off, // typescript/switch-exhaustiveness-check finds a missing one
    "eslint/prefer-named-capture-group": off,
    "unicorn/consistent-function-scoping": off, // a helper stands in the page that uses it
    "eslint/sort-keys": off, // the order has a meaning
    "eslint/complexity": off,
    "eslint/max-lines": off,
    "eslint/max-lines-per-function": off,
    "eslint/max-statements": off,
    "eslint/max-params": off,
    "eslint/no-continue": off,
    "import/max-dependencies": off,
    "import/exports-last": off,
    "import/group-exports": off,
    "import/no-relative-parent-imports": off, // the app reads ../src/api.ts
    "jsdoc/require-param": off, // the types say it
    "jsdoc/require-returns": off,
    "typescript/array-type": set({ default: "generic" }),
    "typescript/switch-exhaustiveness-check": set({ considerDefaultExhaustiveForUnions: true }),
    "unicorn/filename-case": set({ cases: { camelCase: true, pascalCase: true } }),
    "unicorn/no-null": off // the database and JSON have it
  },
  overrides: [
    {
      // These tools ask for a default export.
      files: ["*.config.ts", "alchemy.run.ts", "src/worker.ts", "src/entry.server.ts"],
      rules: { "import/no-default-export": off }
    },
    {
      // Programs of their own, each with a bottom where its layers go in.
      files: ["src/main.ts", "src/look.ts", "src/worker.ts"],
      rules: { "effecttsgo/strict-effect-provide": off, "vitest/require-hook": off }
    },
    {
      // Not tests.
      files: ["app/**", "src/entry.client.ts"],
      rules: { "vitest/require-hook": off }
    },
    {
      // The browser's own push and encryption, which are all promises.
      files: ["app/push.ts", "src/push.ts"],
      rules: { "effecttsgo/async-function": off, "effecttsgo/global-fetch": off }
    },
    {
      // Read while deploying, before there is a Config, or only to try things out.
      files: ["src/worker.ts", "src/look.ts"],
      rules: { "effecttsgo/process-env": off, "effecttsgo/process-env-in-effect": off }
    },
    {
      files: ["test/**"],
      rules: {
        // These do not know it.effect, and take its tests for loose code.
        "vitest/no-standalone-expect": off,
        "vitest/consistent-test-it": off,
        "vitest/require-hook": off,
        "vitest/no-importing-vitest-globals": off,
        // Long tests that follow one person through the app.
        "vitest/max-expects": off,
        "vitest/prefer-expect-assertions": off,
        "vitest/require-test-timeout": off,
        "vitest/require-top-level-describe": off,
        "vitest/padding-around-all": off,
        "vitest/padding-around-expect-groups": off,
        "effecttsgo/strict-effect-provide": off,
        // Stand-ins for services that answer with promises.
        "effecttsgo/async-function": off,
        "effecttsgo/global-timers": off,
        "effecttsgo/new-promise": off,
        "effecttsgo/promise-all-in-effect": off,
        "eslint/require-await": off,
        "promise/avoid-new": off,
        "typescript/require-await": off,
        // toBe(true) is stricter than toBeTruthy().
        "vitest/prefer-to-be-falsy": off,
        "vitest/prefer-to-be-truthy": off,
        "vitest/no-conditional-expect": off,
        "vitest/no-conditional-in-test": off,
        "vitest/valid-title": set({ ignoreTypeOfDescribeName: true }), // describe(Install)
        "vitest/valid-expect": set({ maxArgs: 2 }),
        // JSON answers are read as they come, and a wrong one should fail the test.
        "typescript/no-explicit-any": off,
        "typescript/no-non-null-assertion": off,
        "typescript/no-unsafe-argument": off,
        "typescript/no-unsafe-assignment": off,
        "typescript/no-unsafe-call": off,
        "typescript/no-unsafe-member-access": off,
        "typescript/no-unsafe-return": off,
        "typescript/no-unsafe-type-assertion": off
      }
    },
    {
      // Plain JavaScript that the browser runs as it is, so nothing in it has a type.
      files: ["app/public/sw.js"],
      env: { serviceworker: true },
      rules: {
        "effecttsgo/async-function": off,
        "import/unambiguous": off,
        "typescript/no-unsafe-argument": off,
        "typescript/no-unsafe-assignment": off,
        "typescript/no-unsafe-call": off,
        "typescript/no-unsafe-member-access": off,
        "typescript/no-unsafe-return": off,
        "typescript/strict-boolean-expressions": off,
        "unicorn/prefer-global-this": off,
        "vitest/require-hook": off
      }
    }
  ]
})

export const fmt = {
  semi: false,
  trailingComma: "none" as const,
  printWidth: 120,
  sortImports: true,
  ignorePatterns: ["dist/**", "test/nsuns.json"]
}
