import type { SVGProps } from "react";

import { NexusMark } from "./NexusMark";

// Fork: the Nexus X figure replaces the T3 mark everywhere upstream shows it.
export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return <NexusMark {...props} />;
}
