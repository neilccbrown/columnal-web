// The book (book/, built into its own page by scripts/book.ts), opened in a new tab from the Help
// menu, beside the project (Phase 13 step 6; Java's book was on its website, not in the app).
export function bookUrl(): string
{
    return new URL(import.meta.env.BASE_URL + "book/", globalThis.location.href).href;
}

export function openBook(): void
{
    window.open(bookUrl(), "_blank", "noopener");
}
