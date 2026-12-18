import { describe, expect, it, vi } from 'vitest'
import { Vehicore, VehicoreError } from '../src'

function createMockFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response
): typeof globalThis.fetch {
  return vi.fn(handler) as unknown as typeof globalThis.fetch
}

describe('Vehicore SDK', () => {
  it('throws if apiKey is missing or blank', () => {
    expect(() => new Vehicore({ apiKey: '' })).toThrow('Vehicore API key is required')
    expect(() => new Vehicore({ apiKey: '   ' })).toThrow('Vehicore API key is required')
  })

  it('calls OCR plate endpoint with X-API-Key and multipart image', async () => {
    let capturedUrl = ''
    let capturedInit: RequestInit | undefined

    const mockFetch = createMockFetch(async (url, init) => {
      capturedUrl = url
      capturedInit = init
      return new Response(JSON.stringify({ result: 'BE 1015-U', confidence: 0.989 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const res = await client.ocr.plate(new Uint8Array([1, 2, 3]))

    expect(capturedUrl).toBe('https://api.vehicore.pro/api/ocr/plate')
    expect(capturedInit?.method).toBe('POST')
    expect((capturedInit?.headers as Record<string, string>)['X-API-Key']).toBe('vc_test_key')
    expect(capturedInit?.body).toBeInstanceOf(FormData)
    expect((capturedInit?.body as FormData).get('image')).toBeTruthy()
    expect(res.result).toBe('BE 1015-U')
  })

  it('calls OCR odometer endpoint with X-API-Key and multipart image', async () => {
    let capturedUrl = ''
    let capturedInit: RequestInit | undefined

    const mockFetch = createMockFetch(async (url, init) => {
      capturedUrl = url
      capturedInit = init
      return new Response(JSON.stringify({ result: '84512 km' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const res = await client.ocr.odometer(new Uint8Array([1, 2, 3]))

    expect(capturedUrl).toBe('https://api.vehicore.pro/api/ocr/odometer')
    expect(capturedInit?.method).toBe('POST')
    expect((capturedInit?.headers as Record<string, string>)['X-API-Key']).toBe('vc_test_key')
    expect(capturedInit?.body).toBeInstanceOf(FormData)
    expect((capturedInit?.body as FormData).get('image')).toBeTruthy()
    expect(res.result).toBe('84512 km')
  })

  it('calls damage recognition with userLanguage and format', async () => {
    let capturedForm: FormData | undefined
    const mockFetch = createMockFetch(async (_url, init) => {
      capturedForm = init?.body as FormData
      return new Response(JSON.stringify({ result: [] }), { status: 200 })
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    await client.damage.analyze(new Blob(['img']), {
      userLanguage: 'de',
      format: 'inspection',
    })

    expect(capturedForm?.get('userLanguage')).toBe('de')
    expect(capturedForm?.get('format')).toBe('inspection')
  })

  it('calls catalog renders with query parameters', async () => {
    let capturedUrl = ''
    const mockFetch = createMockFetch(async url => {
      capturedUrl = url
      return new Response(
        JSON.stringify({
          unitId: 'porsche_taycan_j1_sedan',
          displayName: 'Porsche Taycan',
          url: 'https://cdn.vehicore.pro/renders/porsche_taycan_j1_sedan.png',
        }),
        { status: 200 }
      )
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const res = await client.renders.get({
      vehicleType: 'car',
      make: 'porsche',
      model: 'taycan',
      year: 2022,
      body: 'sedan',
    })

    expect(capturedUrl).toBe(
      'https://api.vehicore.pro/api/renders?vehicleType=car&make=porsche&model=taycan&year=2022&body=sedan'
    )
    expect(res.unitId).toBe('porsche_taycan_j1_sedan')
  })

  it('returns ArrayBuffer when anonymize response=image', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const mockFetch = createMockFetch(async () => new Response(bytes, { status: 200 }))

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const result = await client.anonymize.all(new Uint8Array([1, 2]), { response: 'image' })

    expect(result).toBeInstanceOf(ArrayBuffer)
    expect((result as ArrayBuffer).byteLength).toBe(4)
  })

  it('parses Retry-After and JSON error payload into VehicoreError', async () => {
    const mockFetch = createMockFetch(
      async () =>
        new Response(JSON.stringify({ message: 'Inference capacity reached', code: 'BUSY' }), {
          status: 503,
          headers: { 'Retry-After': '2', 'Content-Type': 'application/json' },
        })
    )

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })

    await expect(client.ocr.plate(new Uint8Array([1]))).rejects.toMatchObject({
      name: 'VehicoreError',
      status: 503,
      code: 'BUSY',
      retryAfter: 2,
      message: 'Inference capacity reached',
    })

    try {
      await client.ocr.plate(new Uint8Array([1]))
    } catch (err) {
      expect(err).toBeInstanceOf(VehicoreError)
    }
  })

  it('does not attach X-API-Key to public health endpoints', async () => {
    let capturedHeaders: Record<string, string> = {}
    const mockFetch = createMockFetch(async (_url, init) => {
      capturedHeaders = (init?.headers as Record<string, string>) ?? {}
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 })
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const res = await client.ocr.health()

    expect(res.status).toBe('ok')
    expect(capturedHeaders['X-API-Key']).toBeUndefined()
  })

  it('sends multipart images and dates to POST /api/defraud/images', async () => {
    let capturedUrl = ''
    let capturedForm: FormData | undefined
    const mockFetch = createMockFetch(async (url, init) => {
      capturedUrl = url
      capturedForm = init?.body as FormData
      return new Response(
        JSON.stringify({ riskLevel: 'low', images: [{ filename: 'image-1.jpg', sha256: 'abc', dHash: '1234567890abcdef', flags: [] }] }),
        { status: 200 }
      )
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const res = await client.defraud.images({
      images: [new Uint8Array([1, 2, 3])],
      lossDate: '2026-12-16',
    })

    expect(capturedUrl).toBe('https://api.vehicore.pro/api/defraud/images')
    expect(capturedForm?.get('lossDate')).toBe('2026-12-16')
    expect(res.images[0]?.dHash).toBe('1234567890abcdef')
  })

  it('calls POST /api/vehicle/decode and GET /api/vehicle/selection', async () => {
    const urls: string[] = []
    const mockFetch = createMockFetch(async url => {
      urls.push(url)
      return new Response(JSON.stringify({ sources: ['rdw_nl'], confidence: 'high', vehicle: { make: 'AUDI' }, specs: {} }), {
        status: 200,
      })
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    await client.vehicle.decode({ plate: 'R216VJ', country: 'NL' })
    await client.vehicle.selection({ make: 'bmw', year: 2020 })

    expect(urls[0]).toBe('https://api.vehicore.pro/api/vehicle/decode')
    expect(urls[1]).toBe('https://api.vehicore.pro/api/vehicle/selection?make=bmw&year=2020')
  })

  it('calls POST /api/valuation/market-summary', async () => {
    let capturedUrl = ''
    const mockFetch = createMockFetch(async url => {
      capturedUrl = url
      return new Response(JSON.stringify({ priceCorridor: { p25: 19900, median: 21990, p75: 23900 } }), {
        status: 200,
      })
    })

    const client = new Vehicore({ apiKey: 'vc_test_key', fetch: mockFetch })
    const res = await client.valuation.marketSummary({ brand: 'AUDI', model: 'A1', country: 'italy', year: 2021 })

    expect(capturedUrl).toBe('https://api.vehicore.pro/api/valuation/market-summary')
    expect(res.priceCorridor?.median).toBe(21990)
  })
})
