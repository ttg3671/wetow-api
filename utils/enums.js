export const UserType = Object.freeze({
    TOW_COMPANY: 'TOW_COMPANY',
    MECHANIC_SHOP: 'MECHANIC_SHOP',
    ADMIN: 'ADMIN',
    CUSTOMER: 'CUSTOMER'
});

export const ServiceRequestStatus = Object.freeze({
    PENDING: 'PENDING',
    BIDDING: 'BIDDING',
    ACCEPTED: 'ACCEPTED',
    COMPLETED: 'COMPLETED',
    CANCELLED: 'CANCELLED'
});

export const BidStatus = Object.freeze({
    PENDING: 'PENDING',
    ACCEPTED: 'ACCEPTED',
    REJECTED: 'REJECTED'
});

export const DocumentType = Object.freeze({
    W9: 'W9',
    INSURANCE: 'Insurance',
    BUSINESS_LICENSE: 'Business_License'
});

export const ServiceCategory = Object.freeze({
    TOWING: 'TOWING',
    MECHANIC: 'MECHANIC'
});

export const Status = Object.freeze({
    ACTIVE: 'Active',
    INACTIVE: 'Inactive'
});