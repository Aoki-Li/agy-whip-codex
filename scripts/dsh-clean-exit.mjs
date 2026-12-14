// Ensures `dsh headless` exits cleanly on Windows after Cordis teardown
// instead of hanging forever on unreleased native libuv handles.
export const name = "headless-clean-exit";

export function apply(ctx) {
  ctx.effect(() => () => {
    const timer = setTimeout(() => {
      const code = typeof process.exitCode === "number" ? process.exitCode : 0;
      process.stdout.write("", () => process.exit(code));
    }, 500);
    timer.unref();
  });
}
