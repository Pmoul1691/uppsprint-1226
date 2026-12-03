import BookDownloadPage from "@/components/BookDownloadPage";
import { pageMeta } from "../seo";

export function meta() {
  return pageMeta("/book");
}

export default function BookRoute() {
  return <BookDownloadPage />;
}
