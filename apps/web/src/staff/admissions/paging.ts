type Page<T> = { items: T[]; next: string | null };

export async function allPages<T>(fetchPage: (after: string | undefined) => Promise<Page<T> | undefined>): Promise<T[] | undefined> {
  const items: T[] = [];
  let after: string | undefined;
  do {
    const page = await fetchPage(after);
    if (!page) return undefined;
    items.push(...page.items);
    after = page.next ?? undefined;
  } while (after);
  return items;
}
