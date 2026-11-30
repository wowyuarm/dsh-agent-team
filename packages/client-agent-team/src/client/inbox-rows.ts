import type { AgentTeamInbox, AgentTeamInboxItem, AgentTeamMainInboxItem } from '@contexera/dsh-agent-team/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'

interface WorkspaceRow {
  readonly workspaceId: WorkspaceId
  readonly workspaceTitle: string
}

export interface TeamThreadInboxRow extends WorkspaceRow {
  readonly kind: 'thread'
  readonly item: AgentTeamInboxItem
}

export interface TeamMainInboxRow extends WorkspaceRow {
  readonly kind: 'main'
  readonly item: AgentTeamMainInboxItem
}

export type TeamQueueRow = TeamThreadInboxRow | TeamMainInboxRow
export type InboxSlice = Pick<AgentTeamInbox, 'items' | 'main' | 'recent'>

const RECENT_ROWS_LIMIT = 5

export const rowKey = (row: TeamQueueRow): string => row.kind === 'thread' ? row.item.thread.threadRef : row.item.projectRef

function compareByHostInboxOrder(left: TeamQueueRow, right: TeamQueueRow): number {
  return right.item.directCount - left.item.directCount
    || right.item.newestSequence - left.item.newestSequence
    || rowKey(left).localeCompare(rowKey(right))
}

interface InboxWorkspaceRead extends WorkspaceRow {
  readonly result: RemoteResult<AgentTeamInbox>
  readonly lastGood: InboxSlice | undefined
}

export function mergeInboxRows(workspaces: readonly InboxWorkspaceRead[], previousTruncated: boolean) {
  const rows: TeamQueueRow[] = []
  const recentRows: TeamThreadInboxRow[] = []
  for (const { workspaceId, workspaceTitle, result, lastGood } of workspaces) {
    // An unavailable Workspace isn't an empty queue; keep its last rows actionable.
    const slice = result.ok ? result.value : lastGood
    if (slice === undefined) continue
    for (const item of slice.items) rows.push({ kind: 'thread', workspaceId, workspaceTitle, item })
    for (const item of slice.main) rows.push({ kind: 'main', workspaceId, workspaceTitle, item })
    for (const item of slice.recent) recentRows.push({ kind: 'thread', workspaceId, workspaceTitle, item })
  }
  const results = workspaces.map(workspace => workspace.result)
  const firstSuccess = results.find(result => result.ok)
  return {
    // Match the Host's cut: a row retained for a direct notification must not sink below a merely newer row.
    rows: rows.sort(compareByHostInboxOrder),
    // Cap after merging so the way back into recent work doesn't grow with the number of Workspaces.
    recentRows: recentRows.sort(compareByHostInboxOrder).slice(0, RECENT_ROWS_LIMIT),
    humanMemberId: firstSuccess?.value.humanMemberId,
    // With no fresh verdict at all, preserve the footnote instead of implying every queue is complete.
    truncated: firstSuccess === undefined ? previousTruncated : results.some(result => result.ok && result.value.hasMore),
  }
}
