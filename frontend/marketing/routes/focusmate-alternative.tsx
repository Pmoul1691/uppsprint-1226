import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/focusmate-alternative");
}

export default function FocusmateAlternativeRoute() {
  return <SeoLandingPage slug="focusmate-alternative" />;
}
