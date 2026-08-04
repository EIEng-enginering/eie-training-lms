import { syncPublishedExamContent } from "../src/lib/exam-generation";
import { syncProvisionedExams } from "../src/lib/exam-provisioning";
import { prisma } from "../src/lib/prisma";

async function main() {
  const summary = await syncProvisionedExams();
  const generated = await syncPublishedExamContent();
  console.log(
    JSON.stringify(
      {
        syncedCourses: summary.length,
        summary,
        generatedExamSets: generated.length,
        generated,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
