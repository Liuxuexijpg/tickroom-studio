import { crc32, deflateRawSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// A small in-memory ZIP of just the OpenXML entries exercised by the reader.
export function archiveXml(files: Record<string, string>) {
  const parts: Buffer[] = [],
    index: Buffer[] = []
  let offset = 0
  for (const [path, xml] of Object.entries(files)) {
    const bytes = Buffer.from(xml)
    const compressed = deflateRawSync(bytes)
    const name = Buffer.from(path)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(8, 8)
    header.writeUInt32LE(crc32(bytes), 14)
    header.writeUInt32LE(compressed.length, 18)
    header.writeUInt32LE(bytes.length, 22)
    header.writeUInt16LE(name.length, 26)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014b50, 0)
    record.writeUInt16LE(20, 4)
    header.copy(record, 6, 4)
    record.writeUInt32LE(offset, 42)
    parts.push(header, name, compressed)
    index.push(record, name)
    offset += header.length + name.length + compressed.length
  }
  const entries = Object.keys(files).length
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries, 8)
  end.writeUInt16LE(entries, 10)
  const center = Buffer.concat(index)
  end.writeUInt32LE(center.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, center, end])
}
export function samplePdf() {
  const body = '0.2 0.45 0.78 rg\n10 10 60 60 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 2 /Kids [ 3 0 R 4 0 R ] >>',
    ...Array(2).fill(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 180 120] /Resources << >> /Contents 5 0 R >>',
    ),
    '<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: string[] = []
  objects.forEach((obj, i) => {
    offsets.push(String(pdf.length).padStart(10, '0'))
    pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  })
  const start = pdf.length
  pdf +=
    'xref\n0 6\n0000000000 65535 f \n' +
    offsets.map((n) => n + ' 00000 n \n').join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
    start +
    '\n%%EOF\n'
  return pdf
}
export function sampleMaterials(folder: string) {
  const write = (name: string, data: Buffer | string) =>
    writeFileSync(join(folder, name), data)
  write(
    '联调说明.docx',
    archiveXml({
      'word/document.xml':
        '<w:document><w:body><w:p><w:r><w:t>出库重试 &amp; 数量核对</w:t></w:r></w:p></w:body></w:document>',
    }),
  )
  write(
    '验收条件.xlsx',
    archiveXml({
      'xl/sharedStrings.xml': '<sst><si><t>通过项</t></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData><row><c t="s"><v>0</v></c><c><v>17</v></c></row></sheetData></worksheet>',
    }),
  )
  write(
    '联调复盘.pptx',
    archiveXml({
      'ppt/slides/slide2.xml':
        '<p:sld><a:p><a:r><a:t>复盘下一步</a:t></a:r></a:p></p:sld>',
    }),
  )
  write('回执.pdf', samplePdf())
  write(
    '样单.png',
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lw/GPwAAAABJRU5ErkJggg==',
      'base64',
    ),
  )
  write(
    '交付清单.md',
    '# 联调资料 · 第 1 版\n\n## 范围\n- 综合联调\n- 回执核对\n\n## 待处理\n- 复测补偿链路\n- 核对重复出库数据\n',
  )
}
