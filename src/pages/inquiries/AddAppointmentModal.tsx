import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { inquiriesApi } from '../../api/inquiries'
import { Modal } from '../../components/ui/Modal'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Input'
import { Select } from '../../components/ui/Select'
import { useToast } from '../../hooks/useToast'
import { getApiError } from '../../lib/apiError'
import { colors } from '../../theme'
import type { InquiryResponse, InquiryStatus } from '../../types'
import { TIME_SLOTS } from './timeSlots'

/** Inquiries that are still being worked — a converted, dropped or discontinued one can't be given an appointment. */
const OPEN_STATUSES: InquiryStatus[] = ['NEW', 'ATTEMPTED_CONTACT', 'CONTACTED', 'CONSULTATION_SCHEDULED', 'VISITED']
/** Booking an appointment on one of these moves it to Consultation Scheduled, same as the "appointment booked" outcome. */
const PRE_APPOINTMENT_STATUSES: InquiryStatus[] = ['NEW', 'ATTEMPTED_CONTACT', 'CONTACTED']

/**
 * Add an appointment for an inquiry straight from the calendar: pick the inquiry, a date and a time. An inquiry holds
 * one appointment, so choosing one that already has an appointment replaces it (the modal says so first).
 */
export function AddAppointmentModal({ inquiries, defaultDate, defaultTime, onClose }: {
  inquiries: InquiryResponse[]
  defaultDate?: Date
  defaultTime?: string
  onClose: () => void
}) {
  const qc = useQueryClient()
  const { toast } = useToast()
  const [search, setSearch] = useState('')
  const [inquiryId, setInquiryId] = useState('')
  const [date, setDate] = useState(format(defaultDate ?? new Date(), 'yyyy-MM-dd'))
  const [time, setTime] = useState(defaultTime && TIME_SLOTS.some(s => s.value === defaultTime) ? defaultTime : '10:00')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const choices = useMemo(() => {
    const q = search.trim().toLowerCase()
    return inquiries
      .filter(i => OPEN_STATUSES.includes(i.status))
      .filter(i => !q || i.name.toLowerCase().includes(q) || i.phone.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [inquiries, search])

  const chosen = inquiries.find(i => i.id === inquiryId)

  const mut = useMutation({
    mutationFn: () => {
      const iso = new Date(`${date}T${time}:00`).toISOString()
      return inquiriesApi.update(inquiryId, {
        appointmentDate: iso,
        appointmentNotes: notes.trim() || undefined,
        ...(chosen && PRE_APPOINTMENT_STATUSES.includes(chosen.status) ? { status: 'CONSULTATION_SCHEDULED' as InquiryStatus } : {}),
      })
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inquiries'] })
      qc.invalidateQueries({ queryKey: ['inquiry-logs', inquiryId] })
      toast('Appointment added', 'success')
      onClose()
    },
    onError: err => setError(getApiError(err, 'Could not add the appointment')),
  })

  return (
    <Modal
      open
      onClose={onClose}
      title="Add appointment"
      size="md"
      error={error}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!inquiryId || !date || !time} loading={mut.isPending} onClick={() => { setError(null); mut.mutate() }}>
            Add appointment
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Input label="Find an inquiry" placeholder="Search by name or phone" value={search} onChange={e => setSearch(e.target.value)} />
        <Select
          label="Inquiry"
          value={inquiryId}
          onChange={e => setInquiryId(e.target.value)}
          options={[
            { value: '', label: choices.length ? 'Choose an inquiry…' : 'No open inquiries match' },
            ...choices.map(i => ({ value: i.id, label: `${i.name} · ${i.phone}` })),
          ]}
        />
        {chosen?.appointmentDate && (
          <p className="text-xs" style={{ color: colors.status.warning }}>
            {chosen.name} already has an appointment on {format(parseISO(chosen.appointmentDate), 'd MMM, yyyy, h:mm a')} — saving will replace it.
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input label="Date" type="date" value={date} onChange={e => setDate(e.target.value)} />
          <Select label="Time" value={time} onChange={e => setTime(e.target.value)}
            options={TIME_SLOTS.map(s => ({ value: s.value, label: s.label }))} />
        </div>
        <div>
          <label className="form-label">Notes (optional)</label>
          <textarea rows={2} className="form-input w-full resize-none" value={notes}
            onChange={e => setNotes(e.target.value)} placeholder="Any notes…" />
        </div>
      </div>
    </Modal>
  )
}
