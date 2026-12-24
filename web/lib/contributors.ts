// Team contribution split, shown on the dashboard.
//
// HOW TO EDIT: change the rows below (name, image count, optional role). The percentages and bars
// are computed from `images`, so you only edit names and counts here — no other file changes needed.
// Keep the counts adding up to the dataset total (1,398) if you want the shares to reflect the whole set.

export type Contributor = {
  name: string; // member's name as it should appear
  images: number; // baseline number of images for this member
  role?: string; // optional: e.g. "Model training", "Web app"
  email?: string; // login email; when this person contributes, their live count adds to this row
};

// Baseline split of the 1,398 images (372 + 350 + 341 + 335 = 1398). The dashboard adds each member's
// live contributions on top, matched by email. Add the other members' emails so their logins map here.
export const CONTRIBUTORS: Contributor[] = [
  { name: "Daggu Rohith Subrahmanya Sai", images: 372, role: "Data collection & model training", email: "rohithdaggu08@gmail.com" },
  { name: "Chaganti Dhanesh Kumar", images: 350, role: "Data collection & federated experiments" },
  { name: "Chintapalli Prem Teja", images: 341, role: "Data collection & web dashboard" },
  { name: "Murala Neethi Surya", images: 335, role: "Data collection & deployment" },
];

export const totalContributedImages = (): number =>
  CONTRIBUTORS.reduce((sum, c) => sum + Math.max(0, c.images), 0);

// Each member's share of the total, as a fraction 0..1 (0 when no images are recorded).
export function contributorShares(): Array<Contributor & { share: number }> {
  const total = totalContributedImages();
  return CONTRIBUTORS.map((c) => ({ ...c, share: total > 0 ? Math.max(0, c.images) / total : 0 }));
}
