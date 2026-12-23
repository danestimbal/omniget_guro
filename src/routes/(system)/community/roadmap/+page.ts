import { redirect } from "@sveltejs/kit";

// OmniGet's roadmap is not part of GuroHub; old links open About.
export const load = () => {
  redirect(307, "/community/about");
};
