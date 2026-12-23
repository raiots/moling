import styles from './BookIcon.module.css'

export function BookIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={styles.book}
      aria-hidden="true"
      data-open={open}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        className={styles.cover}
        d="M5 19V5.5A2.5 2.5 0 0 1 7.5 3H19v14H7a2 2 0 0 0 0 4h12M18 17v4M8.5 3v14"
      />
      <g className={styles.pages}>
        <path d="M12 6Q8 3.5 2 4.5v14Q8 17.5 12 20V6" />
        <path d="M12 6Q16 3.5 22 4.5v14Q16 17.5 12 20" />
      </g>
    </svg>
  )
}
