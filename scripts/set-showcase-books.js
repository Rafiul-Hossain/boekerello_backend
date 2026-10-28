/**
 * One-time migration: marks 3 specific books as isShowcase: true
 * Run once with: node scripts/set-showcase-books.js
 */
require('dotenv').config();
const mongoose = require('mongoose');

const SHOWCASE_BOOK_IDS = [
  '6ae0762e010cf40bc79d9d8b',
  '6ae1b47c701dd5f251281271',
  '6ae1bb07701dd5f25128127d',
];

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('MONGO_URI not set in .env');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('Connected to MongoDB');

  const result = await mongoose.connection.db
    .collection('books')
    .updateMany(
      { _id: { $in: SHOWCASE_BOOK_IDS.map((id) => new mongoose.Types.ObjectId(id)) } },
      { $set: { isShowcase: true } },
    );

  console.log(`Matched: ${result.matchedCount}, Updated: ${result.modifiedCount}`);

  if (result.matchedCount < SHOWCASE_BOOK_IDS.length) {
    console.warn(
      `WARNING: Only ${result.matchedCount} of ${SHOWCASE_BOOK_IDS.length} books were found in the database.`,
    );
  } else {
    console.log('All 3 showcase books marked successfully!');
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

