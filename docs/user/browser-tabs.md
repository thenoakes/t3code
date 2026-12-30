# Browser tab labels, headers and comparisons

Nexus can name browser tabs so you can tell them apart at a glance, send your own request headers from each tab, and show two tabs side by side so you can compare pages at the same width.

## Label a tab

Right-click a browser tab in the right panel and choose **Add label…**. Type a short name, up to 16 characters, and press `Enter`. The label shows on the panel tab and in the tab's address bar.

- Each new label gets a colour no other labelled tab is using. Change it from **Label colour** in the same menu.
- **Edit label…** renames it, and **Remove label** takes it off.
- Labels stay with the tab as it navigates, and are kept when you come back to the thread.

## Tabs agents open

A tab an agent is driving shows a grey **auto** chip. Agents can also give the tabs they open a short label, such as **Before** and **After** when comparing two pages. Your own label replaces both.

## Send headers from a tab

Tab headers are an optional feature. Turn them on in **Settings → Nexus tools → Tab headers**, then add the headers you want under **Tab header list**:

- **Header name**: the request header to send, such as `x-variant`.
- **Keyword**: up to 10 characters, shown on tabs in place of the full header name.
- **Icon**: shown beside the keyword, and on panel tabs that send the header.
- **Hosts**: the sites that receive the header, separated by spaces. Each host also covers its subdomains, so `example.com` covers `app.example.com`. Leave it empty to send the header everywhere.

A header is only sent once a tab has a value for it. To set one, click the tags button beside a tab's address bar, fill in the values, and choose **Apply**. The page reloads with the new headers.

- Each tab keeps its own values. Tabs it opens, such as pop-ups, start with the same values.
- While setting a value, Nexus suggests values you used recently and values the thread's other tabs are using.
- A chip in the address bar shows each value. It's grey when the page you're on isn't one of that header's hosts, so the value is set but not being sent.
- To stop sending a header, clear its value. **Clear all** clears every value on the tab.

## Compare two tabs side by side

With two or more browser tabs open, maximize the panel and click the columns button beside a tab's address bar, then pick the tab to show beside it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/nexus/browser-compare-dark.webp" />
  <img src="./images/nexus/browser-compare-light.webp" alt="Two tabs labelled Current and Compact side by side at 640 pixels wide. Compact sends a header, and the site returns a different layout for it" />
</picture>

- Click either side to choose which one your keyboard shortcuts and the panel's tabs act on. Picking another browser tab from the panel's tabs while the right side is chosen replaces that side.
- The arrow button opens the page from one side on the other.
- The link button gives both sides the same viewport size. Every resize on one side, from the handles, the device toolbar or a breakpoint, then applies to both.
- Drag the divider to change how much room each side gets. Double-click it to split the room evenly.
- The cross ends the comparison and leaves the left tab on screen. Restoring the panel to its normal size hides the comparison until you maximize it again.

## Jump to a breakpoint

Breakpoints is an optional feature. Turn it on in **Settings → Nexus tools → Breakpoints**. It starts with Tailwind CSS's breakpoints. Edit, add or remove them under **Breakpoint list** to match your own CSS.

While a tab's device toolbar is on, a strip under the address bar shows two widths for each breakpoint: one pixel below it, and where it starts. Click one to resize the page to that width. The strip also shows the current width and which breakpoint it falls in.

When two tabs side by side share a viewport size, a single strip above both sets the width for both.
