export interface Submission {
  /** The value of the form's `data-whatsapp-form` attribute. */
  name: string;
  formData: FormData;
  request: Request;
}

export interface Answer extends Submission {
  /** True when every number's message was accepted. */
  sent: boolean;
  /** Why not, for a form that was not sent: ArabyBot's error code, `CHALLENGE` or `NETWORK`. */
  error: string | null;
}

export interface PluginArgs {
  /** ArabyBot's send key, `abk_...`, from an environment variable. */
  key: string;
  /** Who gets the message: one phone number with its country code, or a list. Never take it from the form. */
  to: string | string[];
  /** The name of an approved WhatsApp template. */
  template: string;
  /** The template's language, such as `ar`. */
  language?: string;
  /** The number to send from, when the key has more than one. */
  from?: string;
  /** The values of `{{1}}`, `{{2}}`... in the template. By default the form's name and all of its answers. */
  variables?: (submission: Submission) => string[];
  /** The secret key of a Turnstile widget in the form. Without a solved challenge nothing is sent. */
  turnstileSecret?: string;
  /** Where the visitor goes after a form was sent, such as `/thanks/`. */
  thanks?: string;
  /** Your own answer to the visitor, for a sent form and for one that failed. */
  respondWith?: (answer: Answer) => Response | Promise<Response>;
  /** Only for tests. */
  baseUrl?: string;
}

export default function (args: PluginArgs): PagesFunction<any, any, any>;
