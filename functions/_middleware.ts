import type { Answer, PluginArgs, Submission } from "../index";

type Context = EventContext<unknown, string, Record<string, unknown>> & { pluginArgs: PluginArgs };

const NAME = "whatsapp-form";
const TRAP = "whatsapp-form-empty";
const CHALLENGE = "cf-turnstile-response";
const LONGEST_VARIABLE = 700;
const BIGGEST_FORM = 1_000_000;

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** WhatsApp refuses a template variable that is empty, or has line breaks, tabs or long runs of spaces. */
export function oneLine(value: string): string {
  const letters = [...value.replace(/\s+/g, " ").trim()];
  if (letters.length > LONGEST_VARIABLE) return `${letters.slice(0, LONGEST_VARIABLE - 1).join("")}…`;
  return letters.join("") || "-";
}

/** "name: Sara · phone: 0100..." An attached file is named and stays out of the message. */
export function answers(formData: FormData): string {
  const lines = new Map<string, string[]>();
  for (const [field, value] of formData.entries() as IterableIterator<[string, File | string]>) {
    if (field === NAME || field === TRAP || field === CHALLENGE) continue;
    const text = typeof value === "string" ? value.trim() : value.name && `[${value.name}]`;
    if (text) lines.set(field, [...(lines.get(field) ?? []), text]);
  }
  return [...lines].map(([field, values]) => `${field}: ${values.join(", ")}`).join(" · ");
}

/** The same form sent twice within ten minutes, by a second click for example, is one message. */
async function reference(...parts: string[]): Promise<string> {
  const text = [Math.floor(Date.now() / 600_000), ...parts].join("\u001f");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `form-${[...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 40)}`;
}

async function passed(secret: string, token: File | string | null, request: Request): Promise<boolean> {
  if (typeof token !== "string" || !token) return false;
  const remoteip = request.headers.get("CF-Connecting-IP") ?? undefined;
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret, response: token, remoteip }),
  });
  return ((await response.json()) as { success?: boolean }).success === true;
}

/** Sends one message and returns the error's code, or null. */
async function send(args: PluginArgs, to: string, variables: string[], ref: string): Promise<string | null> {
  try {
    const response = await fetch(`${args.baseUrl ?? "https://app.arabybot.com"}/api/v1/messages/template`, {
      method: "POST",
      headers: { Authorization: `Bearer ${args.key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        to,
        template: args.template,
        language: args.language,
        from: args.from,
        variables,
        reference: ref,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await response.json()) as { success?: boolean; error_code?: string };
    return response.ok && body.success ? null : (body.error_code ?? `HTTP_${response.status}`);
  } catch {
    return "NETWORK";
  }
}

async function deliver(args: PluginArgs, submission: Submission): Promise<string | null> {
  const { name, formData, request } = submission;
  // A person never sees this field. Whoever filled it is told that all went well, and nothing is sent.
  if (formData.get(TRAP)) return null;
  if (args.turnstileSecret) {
    const token = formData.get(CHALLENGE);
    if (!(await passed(args.turnstileSecret, token, request).catch(() => false))) return "CHALLENGE";
  }
  const variables = (args.variables?.(submission) ?? [name, answers(formData)]).map(oneLine);
  const numbers = [args.to].flat();
  const errors = await Promise.all(
    numbers.map(async (to) => send(args, to, variables, await reference(name, to, ...variables))),
  );
  for (const error of errors) {
    // The code only: the log is no place for what the visitor wrote.
    if (error) console.error(`whatsapp-forms: the form "${name}" was not sent: ${error}`);
  }
  // With several numbers, one that got the message is enough for the visitor.
  return errors.includes(null) ? null : (errors[0] ?? "NO_NUMBER");
}

function answer(args: PluginArgs, result: Answer): Response | Promise<Response> {
  if (args.respondWith) return args.respondWith(result);
  if (result.sent) {
    if (args.thanks) return Response.redirect(new URL(args.thanks, result.request.url).toString(), 303);
    return new Response("Thank you. Your message has arrived.");
  }
  if (result.error === "CHALLENGE") return new Response("Please go back and tick the box again.", { status: 403 });
  return new Response("Your message did not get through. Please try again in a minute.", { status: 502 });
}

class Form {
  element(form: Element) {
    const name = form.getAttribute("data-whatsapp-form") || "form";
    form.setAttribute("method", "POST");
    form.removeAttribute("action");
    form.append(
      `<input type="hidden" name="${NAME}" value="${escape(name)}">` +
        `<div hidden><label>Leave this empty <input name="${TRAP}" tabindex="-1" autocomplete="off"></label></div>`,
      { html: true },
    );
  }
}

export const onRequestGet = async (context: Context): Promise<Response> => {
  const response = await context.next();
  if (!response.headers.get("Content-Type")?.includes("text/html")) return response;
  return new HTMLRewriter().on("form[data-whatsapp-form]", new Form()).transform(response);
};

export const onRequestPost = async (context: Context): Promise<Response> => {
  const { request, pluginArgs: args } = context;
  if (!/^(application\/x-www-form-urlencoded|multipart\/form-data)\b/i.test(request.headers.get("Content-Type") ?? "")) {
    return context.next();
  }
  if (Number(request.headers.get("Content-Length") ?? 0) > BIGGEST_FORM) return context.next();
  // The site's own functions may want this request, so they get the body unread.
  const formData = await request.clone().formData().catch(() => null);
  const name = formData?.get(NAME);
  if (!formData || typeof name !== "string") return context.next();

  const submission: Submission = { name, formData, request };
  const error = await deliver(args, submission);
  return answer(args, { ...submission, sent: error === null, error });
};
