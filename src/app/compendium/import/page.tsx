import Link from "next/link";
import { FileClock } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { reconcileStalePdfImportJobs } from "@/features/pdf-import/job-control";
import { maximumPdfMegabytes } from "@/features/pdf-import/storage";
import { prisma } from "@/lib/prisma";
import { UploadForm } from "./upload-form";

export const metadata = { title: "Import private content" };

function statusLabel(value: string) {
  return value.replaceAll("_", " ").toLowerCase();
}

export default async function PdfImportPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { error, notice } = await searchParams;
  await reconcileStalePdfImportJobs();
  const jobs = await prisma.importJob.findMany({
    include: { sourceDocument: { include: { sourceBook: true } } },
    orderBy: { createdAt: "desc" },
    take: 12,
  });
  return (
    <>
      <PageHeader
        eyebrow="Compendium · Import"
        title="Import private content"
        description="Extract typed Compendium references—including Species and Backgrounds—from a private local PDF using native text or local Tesseract OCR."
      />
      {error ? <p className="form-error">{error}</p> : null}
      {notice ? <p className="form-notice">{notice}</p> : null}
      <aside className="legal-note">
        DM Forge processes files provided by you. You are responsible for ensuring that you have the
        right to use the documents you import. Private documents and extracted content remain local
        to this installation.
      </aside>
      <UploadForm maximumUploadMb={maximumPdfMegabytes()} />
      <section className="section">
        <div className="section-heading">
          <h2 className="section-title">Recent import jobs</h2>
        </div>
        {jobs.length ? (
          <div className="list">
            {jobs.map((job) => (
              <Link className="list-item" href={`/compendium/import/jobs/${job.id}`} key={job.id}>
                <span>
                  <strong>
                    {job.sourceDocument.sourceBook?.title ?? job.sourceDocument.title}
                  </strong>
                  <span className="muted small block-text">
                    {job.type.replace("_PDF", "").replaceAll("_", " ").toLowerCase()} ·{" "}
                    {job.processedPages} / {job.totalPages || "?"} pages · {job.detectedCandidates}{" "}
                    candidates
                  </span>
                </span>
                <span className="badge">
                  <FileClock size={12} /> {statusLabel(job.status)}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="empty">No private documents have been analyzed yet.</p>
        )}
      </section>
    </>
  );
}
