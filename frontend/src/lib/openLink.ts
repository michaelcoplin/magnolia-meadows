// Open a PDF link that has to be fetched first (a short-lived signed URL).
//
// Browsers, iOS Safari especially, block a new tab opened after an await. So the tab is
// opened right away, inside the tap, and pointed at the link once it arrives.
export async function openLink(getUrl: () => Promise<string>): Promise<void> {
  const tab = window.open('', '_blank')
  try {
    const url = await getUrl()
    if (tab) {
      tab.opener = null
      tab.location.href = url
    } else {
      window.location.assign(url)
    }
  } catch (err) {
    tab?.close()
    throw err
  }
}
