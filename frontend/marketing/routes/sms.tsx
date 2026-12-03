import SmsOptInPage from "@/components/SmsOptInPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/sms");
}

export default function SmsRoute() {
  return <SmsOptInPage />;
}
