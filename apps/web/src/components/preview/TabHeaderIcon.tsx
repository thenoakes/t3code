// Fork: the Tab headers optional feature.
import type { TabHeaderIcon as TabHeaderIconName } from "@t3tools/contracts/tabHeaders";
import {
  Bug,
  Flag,
  FlaskConical,
  GitBranch,
  Globe,
  KeyRound,
  type LucideIcon,
  Server,
  Split,
  Tag,
  User,
} from "lucide-react";

const TAB_HEADER_ICON_COMPONENTS: Record<TabHeaderIconName, LucideIcon> = {
  tag: Tag,
  flag: Flag,
  split: Split,
  branch: GitBranch,
  flask: FlaskConical,
  globe: Globe,
  user: User,
  key: KeyRound,
  server: Server,
  bug: Bug,
};

export function TabHeaderIcon(props: {
  readonly icon: TabHeaderIconName | undefined;
  readonly className?: string;
}) {
  const Icon = TAB_HEADER_ICON_COMPONENTS[props.icon ?? "tag"];
  return <Icon aria-hidden className={props.className ?? "size-3 shrink-0"} />;
}
