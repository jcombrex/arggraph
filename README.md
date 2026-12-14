# MSNightmare HN argument genealogy — v2

Files: GraphML for Gephi/yEd/Cytoscape; node and edge CSVs; JSON for further processing.

Coverage: the archive snapshot reported 418 total comments and 172 loaded. This graph contains 51 substantive comment nodes selected from those visible comments, 14 analyst-created topic nodes, and the root thread. It is not a full export of all 418 comments or a verbatim transcript of all 172 loaded comments. Deleted/flagged/collapsed comments may be missing.

Graph semantics:
- Comment nodes represent substantive contributions by commenters.
- Topic nodes cluster related claims.
- `about` assigns a comment to a topic; `in_thread` connects it to the story.
- Other edge types are analyst-inferred logical relationships, not HN reply metadata.
- Reply nesting is not fully encoded because the archive's rendered list does not expose a complete parent ID for every loaded comment.

Evidence discipline: comment nodes are labelled `commenter_claim_not_independently_verified`. This graph maps what people argued, not what happened. It does not establish cause of death, drug use, foul play, police responsibility, employment chronology, or immigration consequences. Repetition and popularity are not corroboration.

Gephi suggestions: style nodes by `kind`; filter by `stance` or `evidence`; filter edges by `relationship`; size by degree/PageRank only as a measure of discussion centrality, not truth or credibility. Open `url` for source comments where exact IDs were resolved.
