import { NextRequest, NextResponse } from "next/server";
import { MetaAdImportJob } from "@/models/MetaAdImportJob";
import {
  createAndRunAdImportJob,
  resumeAdImportJob,
} from "@/server/meta/marketing/meta-marketing-api";
import { MetaAdReportingLevel } from "@/models/MetaAdReport";
import { withAdminRoute } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = withAdminRoute(
  async (_request: NextRequest, { tenantId }) => {
    const jobs = await MetaAdImportJob.find({ tenantId })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();

    return NextResponse.json({
      ok: true,
      tenantId,
      jobs,
    });
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Error listing sync jobs",
  }
);

export const POST = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    try {
      const body = await request.json().catch(() => ({}));
      const { action, jobId, since, until, level } = body;

      if (action === "resume" && jobId) {
        const job = await resumeAdImportJob(jobId);
        return NextResponse.json({
          ok: true,
          tenantId,
          message: `Job ${jobId} status is now ${job.status}.`,
          job,
        });
      }

      const today = new Date().toISOString().slice(0, 10);
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

      const sinceDate = since || thirtyDaysAgo;
      const untilDate = until || today;
      const targetLevel: MetaAdReportingLevel = level || "campaign";

      const job = await createAndRunAdImportJob({
        since: sinceDate,
        until: untilDate,
        level: targetLevel,
        tenantId,
      });

      return NextResponse.json({
        ok: true,
        tenantId,
        message: `Sync job ${job.jobId} completed with status: ${job.status}.`,
        job,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Error running sync job";
      return NextResponse.json({ ok: false, error: message }, { status: 400 });
    }
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    autoConnectDb: false,
    defaultErrorMessage: "Error running sync job",
  }
);

export const DELETE = withAdminRoute(
  async (request: NextRequest, { tenantId }) => {
    const searchParams = request.nextUrl.searchParams;
    const jobId = searchParams.get("jobId");
    const status = searchParams.get("status");

    if (jobId) {
      const res = await MetaAdImportJob.deleteOne({ tenantId, jobId });
      return NextResponse.json({
        ok: true,
        tenantId,
        message: `Deleted job ${jobId}`,
        deletedCount: res.deletedCount,
      });
    }

    if (status === "failed") {
      const res = await MetaAdImportJob.deleteMany({
        tenantId,
        status: "failed",
      });
      return NextResponse.json({
        ok: true,
        tenantId,
        message: `Cleared ${res.deletedCount} failed sync job(s).`,
        deletedCount: res.deletedCount,
      });
    }

    return NextResponse.json(
      { ok: false, error: "Specify jobId or status=failed to delete." },
      { status: 400 }
    );
  },
  {
    superAdminOnly: true,
    requireMetaSuite: true,
    defaultErrorMessage: "Error deleting sync jobs",
  }
);
