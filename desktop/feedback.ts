import {
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { emptyBook, issueBook, recordChange } from '../src/domain/feedback.ts'

// Fixed path only. Feedback is intentionally independent of the selected workspace and vault.
export function localFeedback(profile: string, version: string) {
  const file = join(profile, 'feedback.json')
  const read = () =>
    existsSync(file)
      ? issueBook.parse(JSON.parse(readFileSync(file, 'utf8')))
      : emptyBook()
  return {
    read,
    write(input: unknown) {
      const book = recordChange(read(), input, version)
      const partial = file + '.' + randomUUID() + '.tmp'
      writeFileSync(partial, JSON.stringify(book, null, 2), {
        flag: 'wx',
        mode: 0o600,
        flush: true,
      })
      try {
        renameSync(partial, file)
      } catch (error) {
        unlinkSync(partial)
        throw error
      }
      return book
    },
  }
}
