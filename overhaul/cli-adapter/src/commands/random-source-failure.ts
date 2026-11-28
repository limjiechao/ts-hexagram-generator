import type { RandomSource } from '@hexagram/application/random-source'

/** A failure of the Random Source, so its line can be told from the Clock's. */
export class RandomSourceFailureError extends Error {
  override readonly name = 'RandomSourceFailureError'

  constructor(cause: unknown) {
    super('the Random Source failed', { cause })
  }
}

/** The Random Source, its every failure thrown as a `RandomSourceFailureError`. */
export function namingRandomSourceFailure(
  randomSource: RandomSource,
): RandomSource {
  return {
    integerBelow: (bound) => {
      try {
        return randomSource.integerBelow(bound)
      } catch (error) {
        throw new RandomSourceFailureError(error)
      }
    },
  }
}
