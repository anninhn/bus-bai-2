// Metro Line 1 Asset
// Source: Manual extraction from transit data
// Stations: 14

export const metroLine1 = {
    type: 'line',
    name: 'Metro Line 1 (Ben Thanh - Suoi Tien)',
    color: '#f472b6',
    length: '19.7km',
    stationCount: 14,
    stations: [
        { id: 7003, name: 'Ga Bến Thành', lat: 10.770838, lng: 106.697513, type: 'Underground', order: 1 },
        { id: 7004, name: 'Ga Nhà hát Thành phố', lat: 10.775275, lng: 106.701976, type: 'Underground', order: 2 },
        { id: 7005, name: 'Ga Ba Son', lat: 10.781556, lng: 106.708011, type: 'Underground', order: 3 },
        { id: 7006, name: 'Ga Văn Thánh', lat: 10.796011, lng: 106.715446, type: 'Elevated', order: 4 },
        { id: 7007, name: 'Ga Tân Cảng', lat: 10.79854, lng: 106.723144, type: 'Elevated', order: 5 },
        { id: 7008, name: 'Ga Thảo Điền', lat: 10.800469, lng: 106.73361, type: 'Elevated', order: 6 },
        { id: 7009, name: 'Ga An Phú', lat: 10.802134, lng: 106.74229, type: 'Elevated', order: 7 },
        { id: 7010, name: 'Ga Rạch Chiếc', lat: 10.808505, lng: 106.755261, type: 'Elevated', order: 8 },
        { id: 7011, name: 'Ga Phước Long', lat: 10.821446, lng: 106.758179, type: 'Elevated', order: 9 },
        { id: 7012, name: 'Ga Bình Thái', lat: 10.832647, lng: 106.763908, type: 'Elevated', order: 10 },
        { id: 7013, name: 'Ga Thủ Đức', lat: 10.846383, lng: 106.771633, type: 'Elevated', order: 11 },
        { id: 7016, name: 'Ga Khu Công nghệ Cao', lat: 10.858975, lng: 106.788837, type: 'Elevated', order: 12 },
        { id: 7014, name: 'Ga Đại học Quốc Gia', lat: 10.866313, lng: 106.801261, type: 'Elevated', order: 13 },
        { id: 7015, name: 'Ga Bến xe Suối Tiên', lat: 10.879499, lng: 106.81406, type: 'Terminus', order: 14 }
    ],
    segments: {
        underground: { from: 1, to: 3, lengthKm: 2.6 },
        elevated: { from: 4, to: 14, lengthKm: 17.1 }
    },
    metadata: {
        operator: 'HURC1',
        openingYear: 2024,
        source: 'MAUR - Management Authority for Urban Railways'
    }
};
