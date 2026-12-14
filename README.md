# MSNightmare Hacker News argument graph

Files:
- `msnightmare_hn_argument_graph.graphml`: directed GraphML for Gephi, yEd, Cytoscape, etc.
- `msnightmare_hn_nodes.csv`: node table.
- `msnightmare_hn_edges.csv`: edge table.

## Scope and method
This is a curated, evidence-aware graph built from visible comment text and reply branches in the archived Hacker News mirror for item 50856761. It is not a complete scrape of every comment. The archive page reported 380 comments at retrieval; many are hidden, flagged, collapsed, or not included in the selected branches.

Comment nodes use the original HN item/comment IDs surfaced by the mirror in their URLs. Topic nodes group discussion strands. Edges distinguish:
- `reply_to`: reply-tree relation explicitly shown by the archive.
- `attacks`, `qualifies`, `offers_alternative_explanation`, etc.: analytical relations inferred from the content, not platform metadata.
- `about`: a comment's topic assignment.

## Important epistemic cautions
The thread contains unverified and sometimes contradictory claims about the cause and circumstances of death, employment chronology, immigration, and drug use. The graph records what commenters said, not whether it is true. In particular, fentanyl use/overdose, foul play, and causal responsibility are not established by this discussion. General arguments about mental health or AI-driven unemployment should not be read as explanations of this individual's death.

## Suggested Gephi styling
- Node shape/color by `kind`: comments vs topics.
- Node size by degree.
- Edge color by `edge_type`: reply-tree vs analytical relation.
- Filter by topic nodes or search authors.
- Use the `url` node attribute to open the corresponding comment page.
