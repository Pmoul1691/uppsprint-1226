import SeoLandingPage from "@/components/SeoLandingPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/ultradia-vs-google-meet");
}

export default function UltradiaVsGoogleMeetRoute() {
  return <SeoLandingPage slug="ultradia-vs-google-meet" />;
}
