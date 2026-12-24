// a function of the site itself, to see that the plugin leaves other requests alone
export const onRequestPost: PagesFunction = async ({ request }) => new Response(`own: ${await request.text()}`);
