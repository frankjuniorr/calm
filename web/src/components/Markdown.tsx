import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Renders user notes as Markdown (no raw HTML), styled for the dark UI. */
export default function Markdown({ children }: { children: string }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed text-zinc-300 break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
        h1: (p) => <h3 className="mt-3 serif text-xl text-zinc-100" {...p} />,
        h2: (p) => <h3 className="mt-3 serif text-xl text-zinc-100" {...p} />,
        h3: (p) => <h4 className="mt-2 serif text-lg text-zinc-100" {...p} />,
        p: (p) => <p {...p} />,
        a: (p) => <a className="text-accent underline" target="_blank" rel="noreferrer" {...p} />,
        ul: (p) => <ul className="list-disc space-y-1 pl-5" {...p} />,
        ol: (p) => <ol className="list-decimal space-y-1 pl-5" {...p} />,
        blockquote: (p) => <blockquote className="border-l border-line pl-3 text-zinc-400" {...p} />,
        code: (p) => <code className="mono bg-surface-2 px-1 py-0.5 text-xs" {...p} />,
        pre: (p) => <pre className="overflow-x-auto mono border border-line bg-bg p-3 text-xs" {...p} />,
        hr: () => <hr className="border-line" />,
        table: (p) => <div className="overflow-x-auto"><table className="w-full text-xs" {...p} /></div>,
        th: (p) => <th className="border-b border-line p-1.5 text-left" {...p} />,
        td: (p) => <td className="border-b border-line p-1.5" {...p} />,
      }}>{children}</ReactMarkdown>
    </div>
  )
}
