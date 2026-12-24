import { expect, it } from 'vitest'
import { readImageHeader } from '../player/image-size.ts'
import { emptyImage, NO_IMAGE, ownImageId, ownImagePath } from './image-values.ts'
import { isPackagePath } from './paths.ts'

const id = '0123456789abcdef'.repeat(4)

it('has values that no file in a package can have', () => {
  expect([NO_IMAGE, ownImagePath(id)].map(isPackagePath)).toEqual([false, false])
})

it('knows the images of the person by their id', () => {
  expect(ownImageId(ownImagePath(id))).toBe(id)
  for (const other of [NO_IMAGE, id, ownImagePath('0a'), ownImagePath(id.toUpperCase()), `${ownImagePath(id)}/..`, `${ownImagePath(id)}\n`, 1, undefined]) {
    expect(ownImageId(other)).toBeUndefined()
  }
})

it('has a file of one pixel for no image', () => {
  expect(readImageHeader(emptyImage())).toEqual({ type: 'image/png', width: 1, height: 1 })
})
