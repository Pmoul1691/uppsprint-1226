import ClaudeConnectorPage from "@/components/ClaudeConnectorPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/claude-connector");
}

export default function ClaudeConnectorRoute() {
  return <ClaudeConnectorPage />;
}