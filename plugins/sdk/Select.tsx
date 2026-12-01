import type { ComponentProps } from "react";

export function Select(props: ComponentProps<"select">) {
  return <select {...props} className="min-h-9 cursor-pointer rounded-lg border border-hairline bg-inset py-1.5 ps-2.5 pe-2 text-[13px] text-ink [&_option]:bg-inset [&_option]:text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-50" />;
}
