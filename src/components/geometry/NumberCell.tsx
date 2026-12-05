"use client"

import { useEffect, useRef, useState } from "react"
import { fmt, readNumber } from "@/lib/model"

type Props = {
  id?: string
  value: number
  digits: number
  empty: "keep" | "zero"
  min0?: boolean
  readOnly?: boolean
  hidden?: boolean
  className?: string
  onValue: (value: number) => void
}

export function NumberCell({ id, value, digits, empty, min0, readOnly, hidden, className, onValue }: Props) {
  const [text, setText] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setText(null)
  }, [value])
  const shown = readOnly ? fmt(value, digits) : (text ?? fmt(value, digits))
  return (
    <input
      ref={inputRef}
      id={id}
      hidden={hidden}
      inputMode="decimal"
      readOnly={readOnly}
      className={className}
      value={shown}
      onFocus={() => {
        if (!readOnly) setText(fmt(value, digits))
      }}
      onChange={(event) => {
        if (readOnly) return
        const raw = event.target.value
        setText(raw)
        const n = readNumber(raw)
        if (n == null) {
          if (empty === "zero") onValue(0)
          return
        }
        onValue(min0 ? Math.max(0, n) : n)
      }}
      onBlur={() => {
        if (readOnly) return
        const n = readNumber(text ?? "")
        if (n == null) {
          if (empty === "zero") onValue(0)
        } else onValue(min0 ? Math.max(0, n) : n)
        setText(null)
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur()
      }}
    />
  )
}

export function TextCell({
  value,
  className,
  readOnly,
  onValue,
}: {
  value: string
  className?: string
  readOnly?: boolean
  onValue: (value: string) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (document.activeElement !== inputRef.current) setText(null)
  }, [value])
  return (
    <input
      ref={inputRef}
      className={className}
      readOnly={readOnly}
      value={text ?? value}
      onFocus={() => {
        if (!readOnly) setText(value)
      }}
      onChange={(event) => {
        if (readOnly) return
        setText(event.target.value)
        onValue(event.target.value)
      }}
      onBlur={() => setText(null)}
    />
  )
}
