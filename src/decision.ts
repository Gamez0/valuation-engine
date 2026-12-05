import { Decimal } from 'decimal.js'
import { z } from 'zod'

const price = z.string().max(256).regex(/^\d+(?:\.\d+)?$/)
  .pipe(z.string().refine(value => new Decimal(value).gt(0), 'Expected a positive price'))
const label = z.string().trim().min(1)

export const decisionSchema = z.strictObject({
  action: z.enum(['KEEP', 'RAISE', 'LOWER', 'WITHDRAW', 'HOLD_REVIEW', 'NEW']),
  previousEntry: price.nullable(),
  proposedEntry: price.nullable(),
  researchId: label,
  rationale: label,
  approvedBy: label,
  approvedAt: z.iso.datetime({ offset: true }).regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/),
})

export function checkDecision(
  decision: z.infer<typeof decisionSchema>,
  context: { previousEntry: string | null; researchId: string; asOf: string; roundedCap: string | null; usable: boolean },
) {
  const { previousEntry, proposedEntry, action } = decision
  const unchanged = (a: string | null, b: string | null) =>
    a === null || b === null ? a === b : new Decimal(a).eq(b)
  const error = (reason: string) => ({ status: 'REJECTED' as const, entry: context.previousEntry, reason })
  if (!unchanged(previousEntry, context.previousEntry)) return error('PREVIOUS_ENTRY_MISMATCH')
  if (decision.researchId !== context.researchId) return error('RESEARCH_ID_MISMATCH')
  if (Date.parse(decision.approvedAt) < Date.parse(context.asOf)) return error('APPROVAL_PRECEDES_RESEARCH')
  if (action === 'WITHDRAW') {
    return previousEntry !== null && proposedEntry === null
      ? { status: 'CHECKED' as const, action, entry: null } : error('DIRECTION_MISMATCH')
  }
  if (action === 'KEEP' || action === 'HOLD_REVIEW') {
    if (!unchanged(previousEntry, proposedEntry) || (action === 'KEEP' && (previousEntry === null || !context.usable))) {
      return error('DIRECTION_OR_EVIDENCE_MISMATCH')
    }
    return { status: 'CHECKED' as const, action, entry: previousEntry }
  }
  if (!context.usable || context.roundedCap === null) return error('UNVERIFIED_CAP')
  if (proposedEntry === null) return error('DIRECTION_MISMATCH')
  const candidate = new Decimal(proposedEntry)
  if (candidate.gt(context.roundedCap)) return error('ABOVE_CAP')
  const directionValid = action === 'NEW' ? previousEntry === null
    : previousEntry !== null && (action === 'RAISE' ? candidate.gt(previousEntry) : candidate.lt(previousEntry))
  if (!directionValid) return error('DIRECTION_MISMATCH')
  return { status: 'CHECKED' as const, action, entry: proposedEntry }
}
