import IntegrationsPage from "@/components/IntegrationsPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/integrations");
}

export default function IntegrationsRoute() {
  return <IntegrationsPage />;
}
