import Link from "next/link";
import { PageHeader } from "@/components/page-header";

export default function NotFound() {
  return (
    <>
      <PageHeader
        eyebrow="404"
        title="Record not found"
        description="It may have been removed, or the link is no longer valid."
      />
      <Link className="button" href="/">
        Return to dashboard
      </Link>
    </>
  );
}
