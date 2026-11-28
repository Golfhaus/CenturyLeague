# Century Master Rulebook 1.1 — consolidated edition

This editable supplement and assembly script preserve the approved original Rules of the Game (Sections 1–13) and Rules of the League (Sections 1–5) verbatim. The supplement adds Book I Section 14 and Book II Sections 6–13. The editorial notes are non-normative. No software activation or change to the inaugural tournament is implied.

## Rebuild

Supply the original 15-page `Century_Master_Rulebook_v1.0_VERBATIM.pdf` project source (SHA-256 `278c556edae33900b3ee7d6d6e5797030b52e3a7bd50491430bdffc5be2d24db`). With Python, ReportLab, pypdf, and DejaVu fonts installed, run from repository root:

```sh
python docs/rulebook/build_master_rulebook.py /path/to/Century_Master_Rulebook_v1.0_VERBATIM.pdf /path/to/Century_Master_Rulebook_v1.1_Consolidated.pdf /path/to/build-work
```

The November 28, 2026 consolidated edition contains 34 physical PDF pages. Original pages are inserted as pages 3–12 and 14–18. The builder verifies original extracted text and decoded PDF content streams; independent rendered pixel comparisons also matched all 15 original pages. The original PDF remains a separate baseline. The consolidated PDF includes a contents page and PDF bookmarks. The issued artifact's SHA-256 is `38024cbff704c927abbaf0d5c8ba2d7ccac947a9e96256cb1ded6730c0f015ac` (PDF metadata can differ on subsequent builds).

The late November 28 revision incorporates founding-slot ranking, normal holiday dates, first-of-month administrative starts, declared emergency suspensions and notification categories. All original v1.0 pages remain verbatim; the updated 34-page PDF replaces the prior consolidated edition.
