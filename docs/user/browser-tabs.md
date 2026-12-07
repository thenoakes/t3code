# Browser tab labels and headers

Nexus can name browser tabs so you can tell them apart at a glance, and send your own request headers from each tab, so two tabs on the same site can show different variants side by side.

## Label a tab

Right-click a browser tab in the right panel and choose **Add label…**. Type a short name, up to 16 characters, and press `Enter`. The label shows on the panel tab and in the tab's address bar.

- Each new label gets a colour no other labelled tab is using. Change it from **Label colour** in the same menu.
- **Edit label…** renames it, and **Remove label** takes it off.
- Labels stay with the tab as it navigates, and are kept when you come back to the thread.

## Tabs agents open

A tab an agent is driving shows a grey **auto** chip. Agents can also give the tabs they open a short label, such as **Before** and **After** when comparing two pages. Your own label replaces both.

## Send headers from a tab

Tab headers are an optional feature. Turn them on in **Settings → Optional features → Tab headers**, then add the headers you want under **Tab header list**:

- **Header name**: the request header to send, such as `x-variant`.
- **Keyword**: up to 10 characters, shown on tabs in place of the full header name.
- **Icon**: shown beside the keyword, and on panel tabs that send the header.
- **Hosts**: the sites that receive the header, separated by spaces. Each host also covers its subdomains, so `example.com` covers `app.example.com`. Leave it empty to send the header everywhere.

A header is only sent once a tab has a value for it. To set one, click the tags button beside a tab's address bar, fill in the values, and choose **Apply**. The page reloads with the new headers.

- Each tab keeps its own values. Tabs it opens, such as pop-ups, start with the same values.
- While setting a value, Nexus suggests values you used recently and values the thread's other tabs are using.
- A chip in the address bar shows each value. It's grey when the page you're on isn't one of that header's hosts, so the value is set but not being sent.
- To stop sending a header, clear its value. **Clear all** clears every value on the tab.
