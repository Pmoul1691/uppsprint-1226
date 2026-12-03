import ComparisonPage from "@/components/ComparisonPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/flow-club-alternative");
}

export default function FlowClubAlternativeRoute() {
  return <ComparisonPage slug="flow-club-alternative" />;
}
