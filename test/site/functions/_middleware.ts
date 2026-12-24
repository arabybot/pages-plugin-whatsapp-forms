import whatsappForms from "../../../dist/index.js";

interface Env {
  ARABYBOT_SEND_KEY: string;
  API: string;
}

// Cloudflare's published test keys: one that always passes and one that always fails
const CHALLENGES: Record<string, string> = {
  "/passes/": "1x0000000000000000000000000000000AA",
  "/fails/": "2x0000000000000000000000000000000AA",
};

export const onRequest: PagesFunction<Env> = (context) => {
  const { pathname } = new URL(context.request.url);
  return whatsappForms({
    key: pathname === "/wrong-key/" ? "abk_wrong" : context.env.ARABYBOT_SEND_KEY,
    to: pathname === "/two/" ? ["201000000001", "201000000002"] : "201000000001",
    template: "new_form",
    language: "en",
    thanks: pathname === "/" ? "/thanks/" : undefined,
    variables: pathname === "/own/" ? ({ formData }) => [String(formData.get("phone"))] : undefined,
    turnstileSecret: CHALLENGES[pathname],
    baseUrl: context.env.API,
  })(context);
};
