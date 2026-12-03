import CollaborativeAccountabilityPage from "@/components/CollaborativeAccountabilityPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/collaborative-accountability");
}

export default function CollaborativeAccountabilityRoute() {
  return <CollaborativeAccountabilityPage />;
}
