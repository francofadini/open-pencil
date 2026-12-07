import { tv } from 'tailwind-variants'

import { coworkPhone } from '@/app/cowork/profile'
import commentsTheme from '@/theme/comments'

// cowork's phone app sizes every comment surface for the phone.
export const comments = tv({ ...commentsTheme, defaultVariants: { phone: coworkPhone } })
