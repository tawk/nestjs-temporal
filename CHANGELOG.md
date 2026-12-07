# Changelog

## 11.0.0

- **Breaking Change:** the major version now tracks the NestJS major. Move `"@tawk.to/nestjs-temporal": "^2.0.2"` to `"^11"`.
- Based on upstream `nestjs-temporal` 2.1.0 (was 2.0.1), plus upstream's open PRs #78 and #79. Projects on the public `nestjs-temporal` can switch to `@tawk.to/nestjs-temporal` `^11`; the API is the same.
- **Breaking Change:** `onModuleDestroy` waits for the worker to stop before the app goes on closing, also when the Temporal SDK's own signal handler started the shutdown first. In-flight activities are handled per the worker's `shutdownGraceTime` / `shutdownForceTime`.
- The worker starts in `onApplicationBootstrap`, without the one-second polling delay.
- **Breaking Change:** the activities discovered from `@Activities()` classes replace any `activities` passed in `workerOptions`, and a `connectionOptions` connection replaces `workerOptions.connection`.
- **Breaking Change:** `useFactory` parameters are typed `unknown[]` in `registerClientAsync` and the shared async configurations. A factory with typed parameters (e.g. `(configService: ConfigService) => …`) needs them widened or cast. `registerWorkerAsync` is unchanged.
- **Breaking Change:** `TemporalExplorer.getActivityClasses()` is private.
- `registerClient` without `connection` builds the client from `workflowOptions` (its `connection`, or a lazy default) instead of connecting at startup.
- New `errorOnDuplicateActivities` option: startup fails when two activity classes have an `@Activity()` method of the same name. It checks the activity providers from the DI container, with or without `activityClasses`.
- A missing `workerOptions.taskQueue` logs a warning (the worker is still not created).
- Request-scoped `@Activities()` classes are registered, with a warning (were skipped).
- Dev: upstream's 2.1.0 tooling (NestJS 11 dev dependencies, eslint-config-prettier 10, husky + commitlint); cross-spawn 7.1.2; `npm publish` runs the tests and the build.
