import client from './client'
import type { ApiResponse, AttendanceEditEntry, AttendanceResponse, CheckInRequest, EditAttendanceTimesRequest, CheckOutRequest, EnrollFaceRequest, FaceCheckResponse, FaceModel, GeoCheckResponse, VerifyAttendanceRequest } from '../types'

export const attendanceApi = {
  checkIn: (data: CheckInRequest) =>
    client.post<ApiResponse<AttendanceResponse>>('/attendance/check-in', data).then(r => r.data.data),

  /** Live distance/verified preview against the check-in reference — no attendance record is touched. */
  geoCheck: (params: { clinicId?: string; atOrganisation?: boolean; latitude: number; longitude: number }) =>
    client.get<ApiResponse<GeoCheckResponse>>('/attendance/geo-check', { params }).then(r => r.data.data),

  /** Does this captured face match the enrolled one? Shown live before check-in — nothing is recorded. */
  faceCheck: (data: { faceDescriptor: number[]; faceModel?: FaceModel }) =>
    client.post<ApiResponse<FaceCheckResponse>>('/attendance/face-check', data).then(r => r.data.data),

  checkOut: (data: CheckOutRequest) =>
    client.post<ApiResponse<AttendanceResponse>>('/attendance/check-out', data).then(r => r.data.data),

  today: () =>
    client.get<ApiResponse<AttendanceResponse | null>>('/attendance/today').then(r => r.data.data),

  /** The latest earlier day the caller checked in but never out, or null. */
  pendingCheckout: () =>
    client.get<ApiResponse<AttendanceResponse | null>>('/attendance/pending-checkout').then(r => r.data.data),

  listMine: () =>
    client.get<ApiResponse<AttendanceResponse[]>>('/attendance/my').then(r => r.data.data),

  listAll: (from?: string, to?: string) =>
    client.get<ApiResponse<AttendanceResponse[]>>('/attendance', {
      params: { ...(from && { from }), ...(to && { to }) },
    }).then(r => r.data.data),

  enrollFace: (data: EnrollFaceRequest) =>
    client.post<ApiResponse<null>>('/attendance/enroll-face', data).then(r => r.data),

  verify: (data: VerifyAttendanceRequest) =>
    client.patch<ApiResponse<AttendanceResponse>>('/attendance/today/verify', data).then(r => r.data.data),

  /** One record, for the review page — Business Owner only. */
  getOne: (id: string) =>
    client.get<ApiResponse<AttendanceResponse>>(`/attendance/${id}`).then(r => r.data.data),

  reviewOverride: (id: string, approved: boolean) =>
    client.patch<ApiResponse<AttendanceResponse>>(`/attendance/${id}/review-override`, { approved }).then(r => r.data.data),

  /** Correct a record's login / logout time — Business Owner only; kept in the record's edit history. */
  editTimes: (id: string, data: EditAttendanceTimesRequest) =>
    client.patch<ApiResponse<AttendanceResponse>>(`/attendance/${id}/times`, data).then(r => r.data.data),

  /** The manual corrections made to a record, newest first — Business Owner only. */
  history: (id: string) =>
    client.get<ApiResponse<AttendanceEditEntry[]>>(`/attendance/${id}/history`).then(r => r.data.data),
}
