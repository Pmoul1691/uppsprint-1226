import MethodPage from "@/components/ultradia/MethodPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/method");
}

// Marketing island renders the page anonymously (user=null). CTAs route to
// /auth; logged-in chrome is handled by the CRA app, not the static island.
export default function MethodRoute() {
  return <MethodPage user={null} />;
}
