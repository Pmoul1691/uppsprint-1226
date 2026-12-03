import TeamAccountabilitySoftwarePage from "@/components/TeamAccountabilitySoftwarePage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/team-accountability-software");
}

export default function TeamAccountabilitySoftwareRoute() {
  return <TeamAccountabilitySoftwarePage />;
}
