import { collection, doc, getDocs, increment, setDoc } from "firebase/firestore";
import { getFirebaseDb } from "@/lib/firebase";

// A live contribution tally, one document per user in the top-level `contributions` collection.
// Any signed-in user can read the whole board; each user writes only their own document.
export type LiveContribution = { uid: string; email: string | null; name: string | null; added: number };

export async function fetchContributions(): Promise<LiveContribution[]> {
  const snap = await getDocs(collection(getFirebaseDb(), "contributions"));
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      uid: d.id,
      email: typeof data.email === "string" ? data.email : null,
      name: typeof data.name === "string" ? data.name : null,
      added: typeof data.added === "number" ? data.added : 0,
    };
  });
}

// Increment the signed-in user's contribution count by one (creating their row the first time).
export async function bumpContribution(uid: string, info: { email: string | null; name: string; role?: string }): Promise<void> {
  await setDoc(
    doc(getFirebaseDb(), "contributions", uid),
    { email: info.email ?? "", name: info.name, ...(info.role ? { role: info.role } : {}), added: increment(1) },
    { merge: true },
  );
}
