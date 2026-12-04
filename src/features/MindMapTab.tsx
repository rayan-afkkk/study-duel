import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ReactFlow, Background, Controls, Handle, Position, type Edge, type Node, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, MousePointerClick, RefreshCw } from 'lucide-react'
import type { StudyDoc } from '@/lib/db'
import { useAiTask } from '@/hooks/useAiTask'
import { useSettings } from '@/lib/settings'
import { P } from '@/lib/params'
import { AsyncState } from '@/components/AsyncState'
import { PageBadge } from '@/components/DocViewer'
import { Button } from '@/components/ui/button'
import { getCached } from '@/lib/aiClient'
import { slug } from './ExplanationTab'
import type { MindmapData } from '@shared/schemas'
import { cn, hash } from '@/lib/utils'
import { useIsPhone } from '@/hooks/useMediaQuery'
import { MathText } from '@/components/MathText'

const BRANCH_COLORS = ['#EE6A4F', '#E6B54A', '#6FA8DC', '#6FCF97', '#B39DDB', '#F48FB1', '#4DD0E1']

type MapNodeData = { label: string; color: string; depth: number; selected: boolean; tree?: boolean }

function MapNode({ data }: NodeProps<Node<MapNodeData>>) {
  const d = data
  return (
    <div
      className={cn(
        'cursor-pointer rounded-full border-2 px-4 py-2 text-center font-semibold shadow-lg transition-transform hover:scale-105',
        d.depth === 0 ? 'bg-primary px-6 py-4 font-serif text-2xl font-normal text-primary-foreground' : 'bg-card text-sm',
        d.tree && 'text-left',
        d.tree && d.depth === 0 && 'px-5 py-2.5 text-xl',
        d.depth === 2 && 'text-xs font-medium',
        d.selected && 'ring-4 ring-offset-2 ring-offset-background',
      )}
      style={{ borderColor: d.depth === 0 ? 'transparent' : d.color, ['--tw-ring-color' as string]: d.color, maxWidth: d.tree ? 280 - d.depth * 30 : d.depth === 0 ? 240 : 180 }}
    >
      {/* radial map: lines join bubble centres (the bubble covers the end), so they never curl around a node */}
      <Handle type="target" position={d.tree ? Position.Left : Position.Top} className="!opacity-0" style={d.tree ? undefined : CENTRE} />
      {d.label}
      <Handle type="source" position={Position.Bottom} className="!opacity-0" style={d.tree ? { left: 18 } : CENTRE} />
    </div>
  )
}

const nodeTypes = { map: MapNode }
const CENTRE = { top: '50%', bottom: 'auto', left: '50%', transform: 'translate(-50%, -50%)' }

const ROW = 60

/**
 * Phones: an indented top-down tree (root, then each branch with its topics under it) that fits the
 * screen width at full size, so labels stay readable and the page scrolls normally.
 */
function treeLayout(data: MindmapData, selected?: string) {
  const { root, branches, byParent } = groups(data)
  const nodes: Node<MapNodeData>[] = []
  const edges: Edge[] = []
  if (!root) return { nodes, edges, height: 0 }
  let y = 0
  nodes.push({ id: root.id, type: 'map', position: { x: 0, y }, data: { label: root.label, color: '#fff', depth: 0, selected: selected === root.id, tree: true } })
  y += ROW + 18
  branches.forEach((b, i) => {
    const color = BRANCH_COLORS[i % BRANCH_COLORS.length]
    nodes.push({ id: b.id, type: 'map', position: { x: 22, y }, data: { label: b.label, color, depth: 1, selected: selected === b.id, tree: true } })
    edges.push({ id: `${root.id}-${b.id}`, source: root.id, target: b.id, type: 'smoothstep', style: { stroke: color, strokeWidth: 2.5 } })
    y += ROW
    for (const k of byParent.get(b.id) ?? []) {
      nodes.push({ id: k.id, type: 'map', position: { x: 56, y }, data: { label: k.label, color, depth: 2, selected: selected === k.id, tree: true } })
      edges.push({ id: `${b.id}-${k.id}`, source: b.id, target: k.id, type: 'smoothstep', style: { stroke: color, strokeWidth: 1.5, opacity: 0.7 } })
      y += ROW - 6
    }
    y += 10
  })
  return { nodes, edges, height: y }
}

/**
 * Root → branches → sub-topics, built defensively from AI output: a repeated id is shown once, self or looped
 * parent links and nodes cut off from the root still appear, and extra levels are folded under their branch.
 */
function groups(data: MindmapData) {
  type MapItem = MindmapData['nodes'][number]
  const ids = new Set<string>()
  const list = data.nodes.filter((n) => {
    if (!n.id || ids.has(n.id)) return false
    ids.add(n.id)
    return true
  })
  const byId = new Map(list.map((n) => [n.id, n]))
  const parentOf = (n: MapItem) => (n.parent && n.parent !== n.id && ids.has(n.parent) ? n.parent : null)
  const tops = list.filter((n) => parentOf(n) === null)
  const root: MapItem | undefined = tops[0] ?? list[0]
  const byParent = new Map<string | null, MapItem[]>()
  const branches: MapItem[] = []
  if (!root) return { root, branches, byParent }

  const placed = new Set<string>([root.id])
  const isBranch = (id: string) => branches.some((b) => b.id === id)
  const addBranch = (n: MapItem) => {
    if (placed.has(n.id)) return
    placed.add(n.id)
    branches.push(n)
  }
  // the branch a node hangs from (walking up its parents, stopping at loops)
  const branchOf = (n: MapItem) => {
    const walked = new Set<string>()
    let cur: MapItem | undefined = n
    while (cur && !walked.has(cur.id)) {
      walked.add(cur.id)
      const p = parentOf(cur)
      if (!p || p === root.id) return undefined
      if (isBranch(p)) return p
      cur = byId.get(p)
    }
    return undefined
  }
  const placeKids = () => {
    for (const n of list) {
      if (placed.has(n.id)) continue
      const b = branchOf(n)
      if (!b) continue
      placed.add(n.id)
      byParent.set(b, [...(byParent.get(b) ?? []), n])
    }
  }

  for (const n of list) if (parentOf(n) === root.id) addBranch(n)
  for (const n of tops) addBranch(n) // extra top-level nodes become branches
  placeKids()
  // whatever is still left is cut off from the root (e.g. two nodes pointing at each other): give it a branch
  for (const n of list) {
    if (placed.has(n.id)) continue
    addBranch(n)
    placeKids()
  }
  return { root, branches, byParent }
}

function layout(data: MindmapData, selected?: string) {
  const { root, branches, byParent } = groups(data)
  const nodes: Node<MapNodeData>[] = []
  const edges: Edge[] = []
  if (!root) return { nodes, edges }
  nodes.push({ id: root.id, type: 'map', position: { x: 0, y: 0 }, data: { label: root.label, color: '#fff', depth: 0, selected: selected === root.id }, origin: [0.5, 0.5] })
  const n = Math.max(branches.length, 1)
  branches.forEach((b, i) => {
    const color = BRANCH_COLORS[i % BRANCH_COLORS.length]
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2
    const r1 = 190
    nodes.push({
      id: b.id,
      type: 'map',
      position: { x: Math.cos(angle) * r1 * 1.6, y: Math.sin(angle) * r1 },
      data: { label: b.label, color, depth: 1, selected: selected === b.id },
      origin: [0.5, 0.5],
    })
    edges.push({ id: `${root.id}-${b.id}`, source: root.id, target: b.id, type: 'straight', style: { stroke: color, strokeWidth: 3 } })
    const kids = byParent.get(b.id) ?? []
    const wedge = ((Math.PI * 2) / n) * 0.85
    kids.forEach((k, j) => {
      const a = angle - wedge / 2 + (wedge * (j + 0.5)) / kids.length
      const r2 = 330
      nodes.push({
        id: k.id,
        type: 'map',
        position: { x: Math.cos(a) * r2 * 1.6, y: Math.sin(a) * r2 },
        data: { label: k.label, color, depth: 2, selected: selected === k.id },
        origin: [0.5, 0.5],
      })
      edges.push({ id: `${b.id}-${k.id}`, source: b.id, target: k.id, type: 'straight', style: { stroke: color, strokeWidth: 2, opacity: 0.7 } })
    })
  })
  return { nodes, edges }
}

export function MindMapTab({ doc }: { doc: StudyDoc }) {
  const s = useSettings()
  const ai = useAiTask('mindmap', doc.id, P.mindmap(s), { auto: true })
  const [sel, setSel] = useState<string>()
  const [, setParams] = useSearchParams()
  const phone = useIsPhone()
  const { nodes, edges, height } = useMemo(
    () => (ai.data ? (phone ? treeLayout(ai.data, sel) : { ...layout(ai.data, sel), height: 0 }) : { nodes: [], edges: [], height: 0 }),
    [ai.data, sel, phone],
  )
  const node = ai.data?.nodes.find((n) => n.id === sel)
  // a new map remounts the canvas so it is centred and zoomed to fit again
  const mapKey = useMemo(() => (ai.data ? hash(JSON.stringify(ai.data.nodes)) : 'none'), [ai.data])
  const panel = useRef<HTMLDivElement>(null)
  // phones: the topic card sits under the map, so bring it into view when a topic is tapped
  useEffect(() => {
    if (phone && sel) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [phone, sel])

  const openExplanation = async () => {
    if (!node) return
    const exp = await getCached('explain', doc.id, P.explain(s))
    const words = node.label.toLowerCase().split(/\W+/).filter((w) => w.length > 2)
    let best = exp?.topics[0]?.title
    let bestScore = 0
    for (const t of exp?.topics ?? []) {
      const hay = (t.title + ' ' + t.content).toLowerCase()
      const sc = words.reduce((n, w) => n + (t.title.toLowerCase().includes(w) ? 3 : hay.includes(w) ? 1 : 0), 0)
      if (sc > bestScore) {
        bestScore = sc
        best = t.title
      }
    }
    setParams(best ? { tab: 'explain', topic: slug(best) } : { tab: 'explain' })
  }

  return (
    <AsyncState status={ai.status} error={ai.error} onRetry={() => ai.run()} messages={['Connecting the ideas…', 'Growing branches…', 'Drawing the big picture…']}>
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className={cn('surface relative overflow-hidden', !phone && 'h-[70vh] min-h-[480px]')} style={phone ? { height: height + 90 } : undefined}>
          <ReactFlow
            key={`${phone ? 'tree' : 'radial'}-${mapKey}`}
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            fitView={!phone}
            fitViewOptions={{ padding: 0.08 }}
            minZoom={0.2}
            defaultViewport={phone ? { x: 16, y: 66, zoom: 1 } : undefined}
            // phones: a fixed, readable tree — let the page scroll instead of the canvas grabbing every swipe
            panOnDrag={!phone}
            zoomOnScroll={!phone}
            zoomOnPinch={!phone}
            zoomOnDoubleClick={!phone}
            preventScrolling={!phone}
            nodesDraggable={!phone}
            onNodeClick={(_, n) => setSel(n.id)}
            onPaneClick={() => setSel(undefined)}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="hsl(var(--border))" gap={28} />
            {!phone && <Controls showInteractive={false} className="!rounded-xl !border !bg-card [&>button]:!border-border [&>button]:!bg-card [&>button]:!fill-foreground" />}
          </ReactFlow>
          <Button variant="secondary" size="sm" className="absolute right-3 top-3" onClick={() => ai.regenerate()}>
            <RefreshCw /> Regenerate
          </Button>
        </div>
        <AnimatePresence mode="wait">
          {node ? (
            <motion.div ref={panel} key={node.id} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="surface h-fit scroll-mb-28 p-6">
              <p className="section-label">Topic</p>
              <h3 className="mt-2 text-3xl">{node.label}</h3>
              <p className="mt-3 leading-relaxed text-muted-foreground"><MathText text={node.summary} /></p>
              <div className="mt-4 flex items-center justify-between">
                <PageBadge page={node.page} docId={doc.id} />
                <Button size="sm" variant="coral" onClick={openExplanation}>
                  Full explanation <ArrowRight />
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div key="hint" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="dashed-card flex h-fit flex-col items-center gap-3 p-8 text-center">
              <MousePointerClick className="h-8 w-8 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{phone ? 'Tap any topic to see its explanation.' : 'Click any node to see its explanation. Drag to rearrange, scroll to zoom.'}</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </AsyncState>
  )
}
