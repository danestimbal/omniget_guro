import { redirect } from "@sveltejs/kit";

// GuroHub has no community chat; the section opens on About.
export const load = () => {
  redirect(307, "/community/about");
};
