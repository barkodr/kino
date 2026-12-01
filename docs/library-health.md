# Library Health

Settings > Admin > Library Health (`/api/admin/library-health`). It looks only at the files the Library keeps.
Kino streams everything else when you press Play, so a show you only downloaded part of is not a problem.

The page reads cached data only. It never asks Cinemeta, addons or anything else on the internet.

## Missing Episodes

For each show in the Library, the seasons you keep are the seasons with at least one file.

Listed:

- An episode missing inside a season you keep. It counts when a later episode of that season has a file,
  or when its air date has passed. An episode with no air date after your last file does not count.
- A season with no files that sits between two seasons you keep (you keep 1 and 3, season 2 is missing).
  Episodes in it with a future air date do not count.

Not listed:

- Seasons before the first or after the last season you keep. Those are streamed.
- Episodes that have not aired yet.
- Specials (season 0).
- Shows you ignored.

The episode list is the show's cached list (Cinemeta plus the meta addons, merged). It is only used to count
episodes inside the seasons you keep and between them, never to say a whole new season should be there.

The list is sorted by how many episodes are missing, most first.

Options on the page:

- **Ignore** on a show hides it from Missing Episodes. It is listed under Ignored, with Undo. Stored in the
  `health_ignore` table by the show's id, so it stays after a rescan.
- **Show Whole Missing Seasons** (off by default) also lists every aired season with no files before or after
  the ones you keep. That is the old behaviour.

## Not Matched

Library titles Kino could not name. Only files are listed, streamed titles never are. Fix Match opens the
title with its Fix Match sheet. The rename hint shows the shape of a name Kino reads well.

Names Kino now reads:

- A catalogue number before a film's title, like `M1 The Matrix (1999)` or `WS09 Othello (1995)`. A leading
  token of 1 to 3 capital letters and 1 to 3 digits is dropped when a year follows and a real word is left.
  A few real titles that look like that (U2, X2, K2, B13 and similar) are kept.
- A release name with no spaces or dots, like `eastofedens01e03multi2160p...`. The letters before `s01e03`
  are the show, and it joins the Library show with the same letters (East of Eden).

## Same Show Twice

Two Library titles with the same match that were not joined. Usually one file was read as a film because its
name had no season and episode Kino could read. Fix Match with "This is one episode of a show", or a rename,
puts it with the show.
