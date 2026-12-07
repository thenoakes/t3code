// Fork: the Nexus tools page.
import { createFileRoute } from "@tanstack/react-router";
import { OptionalFeaturesSettingsPanel } from "../components/settings/OptionalFeaturesSettingsPanel";

export const Route = createFileRoute("/_chat/settings/features")({
  component: OptionalFeaturesSettingsPanel,
});
