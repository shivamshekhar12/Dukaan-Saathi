/**
 * Wraps a Google Cloud Firestore instance in the database handle expected by
 * Dukaan Saathi services when running on Cloud Firestore instead of SQLite.
 */
export function createFirestoreDb(firestore) {
  if (!firestore) {
    throw new Error('Firestore instance is required');
  }
  return {
    isFirestore: true,
    firestore,
  };
}
