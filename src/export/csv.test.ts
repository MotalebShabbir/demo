import { describe, expect, it } from 'vitest'
import { escapeCsvField, toCsv } from './csv.ts'

describe('csv export', () => {
  it('prefixes UTF-8 BOM and outputs header + CRLF rows', () => {
    const csv = toCsv([
      {
        Date: '2026-12-27',
        Type: 'Income',
        Description: 'Chick sales',
        Amount: 805,
        Asset: 'No',
        Batch: 'Batch 1',
      },
      {
        Date: '2026-12-28',
        Type: 'Expense',
        Description: 'Feed',
        Amount: -3500,
        Asset: 'No',
        Batch: '',
      },
    ])

    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toBe(
      '\uFEFFDate,Type,Description,Amount,Asset,Batch\r\n' +
        '2026-12-27,Income,Chick sales,805,No,Batch 1\r\n' +
        '2026-12-28,Expense,Feed,-3500,No,',
    )
  })

  it('guards text cells starting with =, +, -, @ with a leading apostrophe', () => {
    expect(escapeCsvField('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)")
    expect(escapeCsvField('+100')).toBe("'+100")
    expect(escapeCsvField('-discount')).toBe("'-discount")
    expect(escapeCsvField('@cmd')).toBe("'@cmd")
  })

  it('does not prefix negative or positive numbers with an apostrophe', () => {
    expect(escapeCsvField(-3500)).toBe('-3500')
    expect(escapeCsvField(-10.05)).toBe('-10.05')
    expect(escapeCsvField(805)).toBe('805')
    expect(escapeCsvField(0)).toBe('0')
    expect(escapeCsvField(-0)).toBe('0')
  })

  it('quotes fields with commas, quotes, or newlines and combines with formula guard', () => {
    expect(escapeCsvField('Tray, "A"')).toBe('"Tray, ""A"""')
    expect(escapeCsvField('Line 1\nLine 2')).toBe('"Line 1\nLine 2"')
    expect(escapeCsvField('=SUM(A1,B1)')).toBe('"\'=SUM(A1,B1)"')
  })

  it('handles empty rows and null/undefined cells', () => {
    expect(toCsv([])).toBe('\uFEFF')
    expect(escapeCsvField(null)).toBe('')
    expect(escapeCsvField(undefined)).toBe('')
  })
})
