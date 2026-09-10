import { MetricCard } from "@/components/metric-card";
import { SectionHeading } from "@/components/section-heading";
import { buildExamProgressRows } from "@/lib/exam-management";
import { getAdminOverviewMetrics } from "@/lib/queries";
import { prisma } from "@/lib/prisma";
import { dateFormatter } from "@/lib/utils";

export default async function AdminReportsPage() {
  const [metrics, examAttempts, moduleProgressRows] = await Promise.all([
    getAdminOverviewMetrics(),
    prisma.examAttempt.findMany({
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        exam: {
          select: {
            id: true,
            title: true,
          },
        },
      },
      orderBy: [{ submittedAt: "desc" }, { startedAt: "desc" }],
    }),
    prisma.moduleProgress.findMany({
      include: {
        user: {
          select: {
            firstName: true,
            lastName: true,
            email: true,
          },
        },
        module: {
          select: {
            title: true,
            course: {
              select: {
                title: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 25,
    }),
  ]);

  const examProgressRows = buildExamProgressRows(
    examAttempts.map((attempt) => ({
      examId: attempt.exam.id,
      examTitle: attempt.exam.title,
      userId: attempt.user.id,
      userName: `${attempt.user.firstName} ${attempt.user.lastName}`.trim(),
      userEmail: attempt.user.email,
      attemptNumber: attempt.attemptNumber,
      score: typeof attempt.score === "number" ? attempt.score : null,
      passed: attempt.passed,
      submittedAt: attempt.submittedAt,
      startedAt: attempt.startedAt,
    })),
  );
  const completedAttempts = examAttempts.filter((attempt) => attempt.submittedAt);
  const passedAttempts = completedAttempts.filter((attempt) => attempt.passed);
  const activeModuleProgressCount = moduleProgressRows.filter(
    (progress) => progress.status !== "NOT_STARTED",
  ).length;
  const averageScore = completedAttempts.length
    ? (
        completedAttempts.reduce(
          (sum, attempt) => sum + (typeof attempt.score === "number" ? attempt.score : 0),
          0,
        ) / completedAttempts.length
      ).toFixed(1)
    : null;

  return (
    <div className="space-y-6">
      <SectionHeading
        eyebrow="Reports"
        title="Operational reporting snapshot"
        description="Phase 1 reporting now includes exam attempt history and learner progress visibility for the super-admin."
      />
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Students" value={`${metrics.students}`} />
        <MetricCard label="Pending Transfers" value={`${metrics.bankTransfers}`} />
        <MetricCard label="Certificates" value={`${metrics.certificates}`} />
        <MetricCard label="Courses" value={`${metrics.courses}`} />
        <MetricCard label="Exam Attempts" value={`${completedAttempts.length}`} />
        <MetricCard label="Learners Examined" value={`${new Set(examAttempts.map((attempt) => attempt.userId)).size}`} />
        <MetricCard label="Exam Passes" value={`${passedAttempts.length}`} />
        <MetricCard label="Average Exam Score" value={averageScore ? `${averageScore}%` : "No scores"} />
        <MetricCard label="Course Activity" value={`${activeModuleProgressCount}`} />
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Learner course activity
        </h2>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          This view shows recent module viewing progress recorded by the secure
          lesson player.
        </p>
        <div className="mt-6 overflow-x-auto">
          <table className="min-w-full text-left text-sm text-slate-700">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-slate-500">
                <th className="px-3 py-3 font-medium">Learner</th>
                <th className="px-3 py-3 font-medium">Course</th>
                <th className="px-3 py-3 font-medium">Module</th>
                <th className="px-3 py-3 font-medium">Slides viewed</th>
                <th className="px-3 py-3 font-medium">Last slide</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-3 py-3 font-medium">Time spent</th>
                <th className="px-3 py-3 font-medium">Latest activity</th>
              </tr>
            </thead>
            <tbody>
              {moduleProgressRows.length ? (
                moduleProgressRows.map((progress) => {
                  const viewedSlides = Array.isArray(progress.viewedSlidesJson)
                    ? progress.viewedSlidesJson.filter((slide) => typeof slide === "number")
                    : [];

                  return (
                    <tr key={progress.id} className="border-b border-slate-100">
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900">
                          {`${progress.user.firstName} ${progress.user.lastName}`.trim()}
                        </div>
                        <div className="text-xs text-slate-500">{progress.user.email}</div>
                      </td>
                      <td className="px-3 py-3">{progress.module.course.title}</td>
                      <td className="px-3 py-3">{progress.module.title}</td>
                      <td className="px-3 py-3">{viewedSlides.length}</td>
                      <td className="px-3 py-3">{progress.lastSlideViewed}</td>
                      <td className="px-3 py-3">{progress.status.replaceAll("_", " ")}</td>
                      <td className="px-3 py-3">{Math.round(progress.timeSpentSeconds / 60)} min</td>
                      <td className="px-3 py-3">{dateFormatter(progress.updatedAt)}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-slate-500">
                    No module activity has been recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="surface-card p-8">
        <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-slate-900">
          Learner exam progress
        </h2>
        <p className="mt-3 text-sm leading-7 text-slate-600">
          This view shows who has taken which exam, how many times they have
          attempted it, their latest mark, and whether they have passed.
        </p>
        <div className="mt-6 overflow-x-auto">
          <table className="min-w-full text-left text-sm text-slate-700">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-slate-500">
                <th className="px-3 py-3 font-medium">Learner</th>
                <th className="px-3 py-3 font-medium">Exam</th>
                <th className="px-3 py-3 font-medium">Attempts</th>
                <th className="px-3 py-3 font-medium">Completed</th>
                <th className="px-3 py-3 font-medium">Best score</th>
                <th className="px-3 py-3 font-medium">Latest score</th>
                <th className="px-3 py-3 font-medium">Passed</th>
                <th className="px-3 py-3 font-medium">Latest activity</th>
              </tr>
            </thead>
            <tbody>
              {examProgressRows.length ? (
                examProgressRows.map((row) => (
                  <tr key={`${row.examId}-${row.userId}`} className="border-b border-slate-100">
                    <td className="px-3 py-3">
                      <div className="font-medium text-slate-900">{row.userName}</div>
                      <div className="text-xs text-slate-500">{row.userEmail}</div>
                    </td>
                    <td className="px-3 py-3">{row.examTitle}</td>
                    <td className="px-3 py-3">{row.totalAttempts}</td>
                    <td className="px-3 py-3">{row.completedAttempts}</td>
                    <td className="px-3 py-3">
                      {typeof row.bestScore === "number" ? `${row.bestScore}%` : "Not marked"}
                    </td>
                    <td className="px-3 py-3">
                      {typeof row.latestScore === "number" ? `${row.latestScore}%` : "In progress"}
                    </td>
                    <td className="px-3 py-3">
                      {row.passedAtLeastOnce ? "Passed at least once" : "Not passed yet"}
                    </td>
                    <td className="px-3 py-3">
                      {row.latestSubmittedAt
                        ? dateFormatter(row.latestSubmittedAt)
                        : `Started ${dateFormatter(row.latestStartedAt)}`}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-slate-500">
                    No exam attempts have been recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
