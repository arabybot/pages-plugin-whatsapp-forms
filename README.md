# WhatsApp forms for Cloudflare Pages

[![Tests](https://github.com/arabybot/pages-plugin-whatsapp-forms/actions/workflows/tests.yml/badge.svg)](https://github.com/arabybot/pages-plugin-whatsapp-forms/actions/workflows/tests.yml)

A [Pages Plugin](https://developers.cloudflare.com/pages/functions/plugins/) that sends the answers of a static form to WhatsApp. Add one attribute to a form in your HTML, and whoever answers your customers gets each submission as a WhatsApp message. It goes through [ArabyBot](https://arabybot.com/integrations/cloudflare-pages?lang=en) and Meta's official WhatsApp Business API.

- Works with any static site on Cloudflare Pages: plain HTML, Astro, Hugo, Eleventy.
- The recipient's number stays in your code and is never in the page.
- A second click does not send a second message.
- A hidden field stops simple robots, and [Turnstile](https://developers.cloudflare.com/turnstile/) is checked on the server if you use it.
- The answers are not stored, and the log holds only error codes.

What arrives:

> New message from the website (contact):
> name: Sara · phone: 0100 000 0000 · message: Is the blue one in stock?
> Sent by the form on your website.

## Install

```sh
npm install https://github.com/arabybot/pages-plugin-whatsapp-forms/releases/download/1.0.0/arabybot-pages-plugin-whatsapp-forms-1.0.0.tgz
```

## Set it up

**1. In ArabyBot.** Connect your WhatsApp number, then create a send key under *Developer tools*. It starts with `abk_`. ArabyBot is a paid service; Meta charges template messages by the recipient's country.

**2. The template.** WhatsApp delivers a business message at any hour only when it uses a template Meta approved. Create one named `new_form` in the *utility* category, with two variables:

> New message from the website ({{1}}):
> {{2}}
> Sent by the form on your website.

**3. The key.** In your Pages project, open *Settings → Variables and Secrets* and add `ARABYBOT_SEND_KEY` as a secret.

**4. The function.** Create `functions/_middleware.ts`:

```ts
import whatsappForms from "@arabybot/pages-plugin-whatsapp-forms";

interface Env {
  ARABYBOT_SEND_KEY: string;
}

export const onRequest: PagesFunction<Env> = (context) =>
  whatsappForms({
    key: context.env.ARABYBOT_SEND_KEY,
    to: "201001234567",
    template: "new_form",
    language: "en",
    thanks: "/thanks/",
  })(context);
```

**5. The form.** Add the attribute; its value is the form's name in the message:

```html
<form data-whatsapp-form="contact">
  <label>Name <input name="name" required></label>
  <label>Phone <input name="phone" type="tel" required></label>
  <label>Message <textarea name="message"></textarea></label>
  <button>Send</button>
</form>
```

You don't need `method` or `action`. The plugin writes them, and it leaves every other form and request alone.

## Settings

| Setting | What it is |
|---|---|
| `key` | ArabyBot's send key |
| `to` | A phone number with its country code, or a list of them |
| `template`, `language` | The approved template and its language |
| `from` | The number to send from, when the key has more than one |
| `thanks` | The page after a sent form. Without it the visitor reads one sentence |
| `variables` | A function that returns the template's variables. By default: the form's name and all of its answers |
| `turnstileSecret` | The secret key of your Turnstile widget |
| `respondWith` | A function that answers the visitor in your own way. It gets `sent`, `error`, `name`, `formData` and `request` |

With a template of your own, choose the variables yourself:

```ts
variables: ({ formData }) => [String(formData.get("name")), String(formData.get("phone"))],
```

## Turnstile

Put the widget in the form as [Cloudflare describes](https://developers.cloudflare.com/turnstile/get-started/) and set `turnstileSecret: context.env.TURNSTILE_SECRET_KEY`. A message without a solved challenge is then refused, and so is every message while Cloudflare's check does not answer.

## Good to know

- WhatsApp refuses line breaks inside a template's variables, so the answers become one line. Each variable is cut at 700 characters.
- An attached file is named in the message and not sent. Forms over 1 MB are passed on to your site without being handled.
- With several numbers in `to`, the visitor is thanked when at least one of them got the message. The others are in the log.
- The same answers sent again within ten minutes count as a second click.

## Tests

`npm test` starts a small Pages site with Wrangler, sends it real forms and reads what arrives at a stand-in for ArabyBot's API. The Turnstile tests use Cloudflare's published test keys.

## Licence

MIT. Made by [ArabyBot](https://arabybot.com?lang=en).
