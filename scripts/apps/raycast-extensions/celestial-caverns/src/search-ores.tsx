import { Action, ActionPanel, Icon, List, Keyboard } from "@raycast/api";
import { useCachedPromise } from "@raycast/utils";
import { useState } from "react";

const WIKI = "https://celestialcaverns.miraheze.org";
const API = `${WIKI}/w/api.php`;

type Ore = { title: string; url: string; icon?: string };

type ApiPage = {
  pageid: number;
  title: string;
  fullurl?: string;
  thumbnail?: { source: string };
};

type ApiResponse = {
  continue?: Record<string, string>;
  query?: { pages: ApiPage[] };
};

// Every page in Category:Ores, with its icon. pageimages returns at most
// 50 thumbnails per request, so page through in batches of 50.
async function fetchOres(): Promise<Ore[]> {
  const pages = new Map<number, ApiPage>();
  let cont: Record<string, string> | undefined = {};
  while (cont) {
    const params = new URLSearchParams({
      action: "query",
      generator: "categorymembers",
      gcmtitle: "Category:Ores",
      gcmnamespace: "0",
      gcmlimit: "50",
      prop: "pageimages|info",
      piprop: "thumbnail",
      pithumbsize: "64",
      pilimit: "50",
      inprop: "url",
      format: "json",
      formatversion: "2",
      ...cont,
    });
    const res = await fetch(`${API}?${params}`, { headers: { "User-Agent": "motherbox-raycast/1.0" } });
    if (!res.ok) throw new Error(`Wiki API returned ${res.status}`);
    const data = (await res.json()) as ApiResponse;
    for (const page of data.query?.pages ?? []) {
      pages.set(page.pageid, { ...pages.get(page.pageid), ...page });
    }
    cont = data.continue;
  }
  return [...pages.values()]
    .map((p) => ({
      title: p.title,
      url: p.fullurl ?? `${WIKI}/wiki/${encodeURIComponent(p.title.replaceAll(" ", "_"))}`,
      icon: p.thumbnail?.source,
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

function searchUrl(text: string): string {
  return `${WIKI}/w/index.php?${new URLSearchParams({ search: text })}`;
}

export default function Command() {
  const [searchText, setSearchText] = useState("");
  const { data, isLoading, revalidate } = useCachedPromise(fetchOres, [], { keepPreviousData: true });

  return (
    <List isLoading={isLoading} filtering={true} onSearchTextChange={setSearchText} searchBarPlaceholder="Search ores…">
      <List.EmptyView
        icon={Icon.MagnifyingGlass}
        title={searchText ? `No ore matches “${searchText}”` : "No ores loaded"}
        actions={
          <ActionPanel>
            {searchText && <Action.OpenInBrowser title="Search the Wiki" url={searchUrl(searchText)} />}
            <Action title="Reload Ore List" icon={Icon.ArrowClockwise} onAction={revalidate} />
          </ActionPanel>
        }
      />
      {data?.map((ore) => (
        <List.Item
          key={ore.title}
          title={ore.title}
          icon={ore.icon ?? Icon.Hammer}
          actions={
            <ActionPanel>
              <Action.OpenInBrowser url={ore.url} />
              <Action.CopyToClipboard title="Copy Page URL" content={ore.url} />
              <Action
                title="Reload Ore List"
                icon={Icon.ArrowClockwise}
                shortcut={Keyboard.Shortcut.Common.Refresh}
                onAction={revalidate}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}
