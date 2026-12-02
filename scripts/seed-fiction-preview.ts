import { PrismaClient } from "@prisma/client";
import { hash } from "@node-rs/argon2";

const prisma = new PrismaClient();
const samples = [
  { slug: "lantern-gate-preview", title: "The Lantern Gate", penName: "E. Marlowe", genre: "Portal fantasy", art: "gateway", featured: true, tags: ["Adventure", "Magic"], blurb: "An ancient gate opens in the forest once a century. For a young mapmaker carrying a lantern that never goes out, the real trouble begins on the other side.", chapters: ["The forest does not appear on maps", "A road with no shadows", "The lantern keeper"] },
  { slug: "after-midnight-preview", title: "After Midnight", penName: "Iris Vale", genre: "Mystery", art: "city", featured: false, tags: ["Urban fantasy"], blurb: "A city that never sleeps begins losing an hour each night. One detective remembers what happened during the missing time.", chapters: ["The first missing hour", "A receipt for yesterday"] },
  { slug: "willow-and-jade-preview", title: "Willow & Jade", penName: "Lin Wen", genre: "Cultivation", art: "mountains", featured: false, tags: ["Progression", "Magic"], blurb: "A ruined mountain teahouse holds the only map to a garden that remembers every secret whispered under its trees.", chapters: ["Tea on the mountain", "The garden ledger"] },
  { slug: "the-star-archive-preview", title: "The Star Archive", penName: "Rowan Grey", genre: "Science fantasy", art: "stars", featured: false, tags: ["Adventure"], blurb: "Under the ruins of an observatory, an apprentice archivist finds a constellation the skies have been trying to forget.", chapters: ["Signal beneath the ridge", "Starlight and stone"] },
];

const previewChapter = [
  "The last signpost before the forest had been painted twice. Under the neat white letters pointing to Hartwick, someone had scratched a warning in the older paint. Elin brushed away the moss and brought her lantern closer.",
  "If you hear your name, walk on.",
  "‘Good advice,’ she said. Talking to herself kept the silence from deciding what to do with her.",
  "The trail narrowed until the branches brushed her shoulders. Farther in, warm light bent between the trees. It touched the stone of an arch, then held there like water caught on the lip of a glass.",
  "On her map, this whole hillside was a blank oval. The surveyor had put a tidy flourish over it and signed his name.",
  "Elin folded the map. She would have words with him, if there was still a town on this side when she came back.",
].join("\n\n");

async function seed() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.endsWith("_fiction")) {
    throw new Error("Use a dedicated local preview database ending in _fiction.");
  }
  // Fixture accounts get a password chosen for this disposable database only; none is stored in the source.
  const password = process.env.FICTION_FIXTURE_PASSWORD ?? "";
  if (password.length < 12) throw new Error("Set FICTION_FIXTURE_PASSWORD (12+ characters) for the local fixture accounts.");
  const passwordHash = await hash(password);
  for (const [index, item] of samples.entries()) {
    const { penName, chapters, ...bookData } = item;
    const user = await prisma.user.upsert({
      where: { email: `fiction-demo-${index}@example.test` }, update: {},
      create: { email: `fiction-demo-${index}@example.test`, username: `fictiondemo${index}`, firstName: penName, lastName: "Preview", passwordHash, emailVerifiedAt: new Date() },
    });
    await prisma.fictionAuthor.upsert({ where: { userId: user.id }, update: {}, create: { userId: user.id, penName, approval: "APPROVED", bio: "Fiction preview contributor." } });
    const book = await prisma.fictionBook.upsert({
      where: { slug: item.slug }, update: {},
      create: { ...bookData, authorId: user.id, approval: "APPROVED", ebook: index === 1, status: index === 1 ? "COMPLETE" : "ONGOING" },
    });
    for (const [order, title] of chapters.entries()) {
      const body = index === 0 && order === 0 ? previewChapter : `This is a sample chapter for the EIE Fiction design preview.\n\n${item.blurb}`;
      await prisma.fictionChapter.upsert({
        where: { bookId_position: { bookId: book.id, position: order + 1 } }, update: {},
        create: { bookId: book.id, position: order + 1, title, body, wordCount: body.split(/\s+/).length, releaseAt: new Date(Date.now() - (index * 3 + order + 1) * 86_400_000) },
      });
    }
  }
  await prisma.user.upsert({
    where: { email: "fiction-applicant@example.test" }, update: {},
    create: { email: "fiction-applicant@example.test", username: "fictionapplicant", firstName: "Fiction", lastName: "Applicant", passwordHash, emailVerifiedAt: new Date() },
  });
  await prisma.user.upsert({
    where: { email: "fiction-admin@example.test" }, update: {},
    create: { email: "fiction-admin@example.test", username: "fictionadmin", firstName: "Admin", lastName: "Preview", passwordHash, emailVerifiedAt: new Date(), role: "ADMIN" },
  });
}

seed().finally(() => prisma.$disconnect());
